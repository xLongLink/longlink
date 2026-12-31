/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { DeferredPromise } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { extUri } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { SCMRevealQueue } from '../../../../../../src/vs/workbench/contrib/scm/browser/scmViewPane.js';

suite('SCM reveal queue', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    const a = URI.file('/a');
    const b = URI.file('/b');
    const c = URI.file('/c');

    /**
     * Creates a queue whose first reveal runs until `firstReveal` completes,
     * so that the requests made in the meantime wait behind it.
     */
    function createQueue() {
        const reveals: { path: string; expandCollapsed: boolean }[] = [];
        const firstReveal = new DeferredPromise<void>();
        const queue = store.add(
            new SCMRevealQueue(extUri, (uri, expandCollapsed) => {
                reveals.push({ path: uri.path, expandCollapsed });
                return reveals.length === 1 ? firstReveal.p : Promise.resolve();
            })
        );

        return { queue, reveals, firstReveal };
    }

    test('expands the resource of an editor change when showing the view replaces its waiting reveal', async () => {
        const { queue, reveals, firstReveal } = createQueue();

        Promise.resolve(queue.queue(a, true)).catch(onUnexpectedError);
        Promise.resolve(queue.queue(b, true)).catch(onUnexpectedError);
        const done = queue.queue(b, false);
        void firstReveal.complete();
        await done;

        assert.deepStrictEqual(reveals, [
            { path: '/a', expandCollapsed: true },
            { path: '/b', expandCollapsed: true }
        ]);
    });

    test('does not expand another resource whose reveal replaces a waiting reveal that expands', async () => {
        const { queue, reveals, firstReveal } = createQueue();

        Promise.resolve(queue.queue(a, true)).catch(onUnexpectedError);
        Promise.resolve(queue.queue(b, true)).catch(onUnexpectedError);
        const done = queue.queue(c, false);
        void firstReveal.complete();
        await done;

        assert.deepStrictEqual(reveals, [
            { path: '/a', expandCollapsed: true },
            { path: '/c', expandCollapsed: false }
        ]);
    });

    test('does not expand the resource again once its reveal that expands has started', async () => {
        const { queue, reveals, firstReveal } = createQueue();

        void firstReveal.complete();
        await queue.queue(b, true);
        await queue.queue(b, false);

        assert.deepStrictEqual(reveals, [
            { path: '/b', expandCollapsed: true },
            { path: '/b', expandCollapsed: false }
        ]);
    });
});
