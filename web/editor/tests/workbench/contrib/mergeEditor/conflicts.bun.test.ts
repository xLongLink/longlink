/* SPDX-License-Identifier: MIT */

import { expect, test } from 'bun:test';

import { resolveConflict } from '../../../../../src/vs/workbench/contrib/mergeEditor/browser/mergeMarkers/conflicts.js';

test('accepting both excludes the shared ancestor and preserves line endings', () => {
    const lines = ['before', '<<<<<<< HEAD', 'local', '||||||| base', 'ancestor', '=======', 'remote', '>>>>>>> branch', 'after'];
    const change = { start: 2, base: 4, separator: 6, end: 8 };
    const read = (from: number, to: number) => lines.slice(from - 1, to - 1).map(line => line + '\r\n').join('');
    expect(resolveConflict(change, 'both', read)).toBe('local\r\nremote\r\n');
    expect(resolveConflict(change, 'current', read)).toBe('local\r\n');
    expect(resolveConflict(change, 'incoming', read)).toBe('remote\r\n');
});

test('empty sides and custom marker lengths work for consecutive conflicts', () => {
    const lines = ['<<<<<<<< ours', '========', 'added', '>>>>>>>> theirs', '<<<<<<< ours', 'deleted', '=======', '>>>>>>> theirs'];
    const first = { start: 1, separator: 2, end: 4 };
    const second = { start: 5, separator: 7, end: 8 };
    const read = (from: number, to: number) => lines.slice(from - 1, to - 1).join('\n');
    expect(resolveConflict(first, 'current', read)).toBe('');
    expect(resolveConflict(first, 'incoming', read)).toBe('added');
    expect(resolveConflict(second, 'incoming', read)).toBe('');
    expect(resolveConflict(second, 'current', read)).toBe('deleted');
});
