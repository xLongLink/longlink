/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'assert';

import { clearMarks, getMarks, mark } from '@/vs/base/common/performance.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/editor/tests/core/common/utils.js';

// Each test uses a unique prefix via a counter to avoid singleton state leaking between tests.
let testCounter = 0;
function uniquePrefix(): string {
    return `test/perf/${testCounter++}/`;
}

suite('clearMarks', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    let prefix: string;

    setup(() => {
        prefix = uniquePrefix();
    });

    teardown(() => {
        clearMarks();
    });

    test('reports marks relative to the same origin after clearing', () => {
        const name = `${prefix}timed`;
        mark(name, { startTime: 25 });
        const marks = getMarks();

        clearMarks();

        assert.strictEqual(marks[0].name, 'code/timeOrigin');
        assert.deepStrictEqual(marks.find((entry) => entry.name === name), { name, startTime: marks[0].startTime + 25 });
        assert.deepStrictEqual(getMarks(), [marks[0]]);
    });

    test('clears a specific mark by exact name', () => {
        const nameA = `${prefix}a`;
        const nameB = `${prefix}b`;
        mark(nameA);
        mark(nameB);

        clearMarks(nameA);

        const remaining = getMarks().filter((m) => m.name.startsWith(prefix));
        assert.deepStrictEqual(
            remaining.map((m) => m.name),
            [nameB]
        );
    });

    test('does not clear marks with a different name', () => {
        const name1 = `${prefix}a`;
        const name2 = `${uniquePrefix()}b`;
        mark(name1);
        mark(name2);

        clearMarks(name1);

        assert.strictEqual(getMarks().filter((m) => m.name === name1).length, 0);
        assert.strictEqual(getMarks().filter((m) => m.name === name2).length, 1);
    });
});
