/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { suite, test } from 'node:test';
import { setImmediate } from 'node:timers/promises';

import { forEachWithConcurrency } from '@web/scripts/editor/core/transpile.ts';

suite('transpile', () => {
    test('bounds concurrent work and processes every item once', async () => {
        const completed: number[] = [];
        let active = 0;
        let maximumActive = 0;

        await forEachWithConcurrency([0, 1, 2, 3, 4], async (item) => {
            active++;
            maximumActive = Math.max(maximumActive, active);
            await setImmediate();
            active--;
            completed.push(item);
        }, 2);

        assert.strictEqual(maximumActive, 2);
        assert.deepStrictEqual(completed.sort(), [0, 1, 2, 3, 4]);
    });

    test('stops scheduling and drains active work before propagating the first error', async () => {
        const started: number[] = [];
        let drained = false;

        await assert.rejects(
            forEachWithConcurrency([0, 1, 2, 3], async (item) => {
                started.push(item);
                if (item === 0) {
                    throw new Error('expected failure');
                }
                await setImmediate();
                if (item === 1) {
                    throw new Error('later failure');
                }
                drained = true;
            }, 3),
            /expected failure/
        );

        assert.deepStrictEqual(started, [0, 1, 2]);
        assert.strictEqual(drained, true);
    });
});
