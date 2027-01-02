import { afterEach, test } from 'bun:test';
import assert from 'node:assert/strict';
import sinon from 'sinon';

import { DisposableStore } from '@/base/common/lifecycle.js';
import { Range } from '@/editor/common/core/range.js';
import { EditSources } from '@/editor/common/textModelEditSource.js';
import { TypingInterval } from '@/editor/contrib/inlineCompletions/browser/model/typingSpeed.js';
import { createTextModel } from '@web/tests/editor/editor/common/testTextModel.js';

const store = new DisposableStore();
afterEach(() => {
    store.clear();
    sinon.restore();
});

test('interval reads preserve the active session through the maximum typing gap', () => {
    const clock = sinon.useFakeTimers({ toFake: ['Date'] });
    const model = store.add(createTextModel(''));
    const typing = store.add(new TypingInterval(model));
    const edits = [{ range: new Range(1, 1, 1, 1), text: 'x' }];
    const type = () => model.applyEdits(edits, false, EditSources.cursor({ kind: 'type' }));

    type();
    clock.tick(999);
    type();
    assert.equal(typing.getTypingInterval().characterCount, 0);
    clock.tick(1);
    type();
    assert.deepEqual(typing.getTypingInterval(), { averageInterval: 500, characterCount: 3 });

    clock.tick(3000);
    type();
    assert.deepEqual(typing.getTypingInterval(), { averageInterval: 1333, characterCount: 4 });
    clock.tick(3001);
    type();
    assert.deepEqual(typing.getTypingInterval(), { averageInterval: 1333, characterCount: 4 });
});

test('paste ends a session without invalidating the cached interval and reset clears history', () => {
    const clock = sinon.useFakeTimers({ toFake: ['Date'] });
    const model = store.add(createTextModel(''));
    const typing = store.add(new TypingInterval(model));
    const edits = [{ range: new Range(1, 1, 1, 1), text: 'x' }];

    model.applyEdits(edits, false, EditSources.cursor({ kind: 'compositionType' }));
    clock.tick(1000);
    model.applyEdits(edits, false, EditSources.cursor({ kind: 'compositionEnd' }));
    const cached = typing.getTypingInterval();
    model.applyEdits(edits, false, EditSources.cursor({ kind: 'paste' }));
    assert.strictEqual(typing.getTypingInterval(), cached);

    clock.tick(1000);
    model.applyEdits(edits, false, EditSources.cursor({ kind: 'type' }));
    assert.notStrictEqual(typing.getTypingInterval(), cached);
    assert.deepEqual(typing.getTypingInterval(), { averageInterval: 1000, characterCount: 2 });
    typing.reset();
    assert.deepEqual(typing.getTypingInterval(), { averageInterval: 0, characterCount: 0 });
});
