/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { tmpdir } from 'os';

import { asPromise } from '@vswork/core/common/async.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { getRandomTestPath } from '@vswork/core/tests/node/testUtils.js';
import { INonRecursiveWatchRequest } from '@vswork/platform/files/common/watcher.js';
import { NodeJSWatcher } from '@vswork/platform/files/node/watcher/nodejs/nodejsWatcher.js';

suite('File Watcher (node.js) pending updates', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    class RecordingWatcher extends NodeJSWatcher {
        watched: INonRecursiveWatchRequest[] = [];

        fail(request: INonRecursiveWatchRequest): void {
            this._onDidWatchFail.fire(request);
        }

        protected override doWatch(requests: INonRecursiveWatchRequest[]): Promise<void> {
            return asPromise(() => {
                this.watched = requests;
            });
        }
    }

    test('omits requests suspended before the pending update runs', async () => {
        const watcher = store.add(new RecordingWatcher(undefined));
        const path = getRandomTestPath(tmpdir(), 'vsctests', 'filewatcher');
        const failed: INonRecursiveWatchRequest = { path, excludes: [], recursive: false };
        const active: INonRecursiveWatchRequest = { ...failed, correlationId: 1 };

        const update = watcher.watch([failed, active]);
        watcher.fail(failed);
        await update;

        assert.deepStrictEqual(watcher.watched, [active]);
    });

    test('a pending update does not restart watches after stop', async () => {
        const watcher = store.add(new RecordingWatcher(undefined));
        const request: INonRecursiveWatchRequest = { path: tmpdir(), excludes: [], recursive: false };

        const update = watcher.watch([request, { ...request, correlationId: 1 }]);
        await watcher.stop();
        await update;

        assert.deepStrictEqual(watcher.watched, []);
    });
});
