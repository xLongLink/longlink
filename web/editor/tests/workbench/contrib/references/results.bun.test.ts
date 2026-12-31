/* SPDX-License-Identifier: MIT */

import { expect, test } from 'bun:test';

import { adjacent } from '../../../../../src/vs/workbench/contrib/references/common/results.js';

test('reference navigation wraps and handles dismissed selections and empty results', () => {
    const items = ['first', 'second', 'third'];
    expect(adjacent(items, 'first', -1)).toBe('third');
    expect(adjacent(items, 'third', 1)).toBe('first');
    expect(adjacent(items, 'second', 1)).toBe('third');
    expect(adjacent(items, 'removed', -1)).toBe('third');
    expect(adjacent(items, undefined, 1)).toBe('first');
    expect(adjacent([], undefined, -1)).toBeUndefined();
});
