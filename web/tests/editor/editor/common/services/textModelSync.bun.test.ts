import { afterEach, test } from 'bun:test';
import assert from 'node:assert/strict';
import sinon from 'sinon';

import { CancellationError } from '@/base/common/errors.js';
import { DisposableStore } from '@/base/common/lifecycle.js';
import { URI } from '@/base/common/uri.js';
import type { IModelService } from '@/editor/common/services/model.js';
import {
    MirrorModel,
    WorkerTextModelSyncClient,
    WorkerTextModelSyncServer
} from '@/editor/common/services/textModelSync/textModelSync.impl.js';
import { upcastPartial } from '@web/tests/editor/core/common/mock.js';
import { createTextModel } from '@web/tests/editor/editor/common/testTextModel.js';

const store = new DisposableStore();
afterEach(() => {
    store.clear();
    sinon.restore();
});

test('only idle models expire and resync starts with fresh content', () => {
    const clock = sinon.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    const idle = store.add(createTextModel('idle'));
    const active = store.add(createTextModel('active'));
    const server = new WorkerTextModelSyncServer();
    const changed = sinon.spy(server, '$acceptModelChanged');
    const service = upcastPartial<IModelService>({ getModel: (uri) => (uri === idle.uri ? idle : active) });
    const client = store.add(new WorkerTextModelSyncClient(server, service));

    client.ensureSyncedResources([idle.uri, active.uri]);
    clock.tick(60_000);
    assert.equal(server.getModels().length, 2);
    client.ensureSyncedResources([active.uri]);
    clock.tick(30_000);

    assert.equal(server.getModel(idle.uri.toString()), undefined);
    idle.setValue('offline');
    active.setValue('online');
    sinon.assert.calledOnce(changed);
    assert.equal(server.getModel(active.uri.toString())?.getValue(), 'online');
    client.ensureSyncedResources([idle.uri]);
    assert.equal(server.getModel(idle.uri.toString())?.getValue(), 'offline');
    client.dispose();
    assert.equal(server.getModels().length, 0);
});

test('large models require force and are removed once when disposed', () => {
    const model = store.add(createTextModel('large'));
    sinon.stub(model, 'isTooLargeForSyncing').returns(true);
    const service = upcastPartial<IModelService>({ getModel: () => model });
    const server = new WorkerTextModelSyncServer();
    const removed = sinon.spy(server, '$acceptRemovedModel');
    const client = store.add(new WorkerTextModelSyncClient(server, service));

    client.ensureSyncedResources([model.uri]);
    assert.equal(server.getModels().length, 0);
    client.ensureSyncedResources([model.uri], true);
    assert.equal(server.getModel(model.uri.toString())?.getValue(), 'large');
    model.dispose();
    assert.equal(server.getModels().length, 0);
    client.dispose();
    sinon.assert.calledOnceWithExactly(removed, model.uri.toString());
});

test('sync reports failed updates but ignores cancellation during shutdown', async () => {
    const model = store.add(createTextModel('initial'));
    const service = upcastPartial<IModelService>({ getModel: () => model });
    const failure = new Error('worker disconnected');
    const warn = sinon.stub(console, 'warn');
    const client = store.add(new WorkerTextModelSyncClient({
        $acceptNewModel: async () => { throw new CancellationError(); },
        $acceptModelChanged: async () => { throw failure; },
        $acceptRemovedModel: async () => { throw new CancellationError(); }
    }, service));

    client.ensureSyncedResources([model.uri]);
    model.setValue('updated');
    client.dispose();
    await Promise.resolve();

    sinon.assert.calledOnce(warn);
    assert.equal(warn.firstCall.args[1], failure);
});

test('words scan lines lazily in order and cannot be replayed', () => {
    const model = new MirrorModel(URI.parse('test:words'), ['one two', '', 'three one'], '\n', 1);
    const pattern = /[a-z]+/g;
    const exec = sinon.spy(pattern, 'exec');

    const words = model.words(pattern);
    sinon.assert.notCalled(exec);
    assert.equal(words[Symbol.iterator]().next().value, 'one');
    sinon.assert.neverCalledWith(exec, 'three one');
    assert.deepEqual([...words], ['two', 'three', 'one']);
    assert.deepEqual([...words], []);
});
