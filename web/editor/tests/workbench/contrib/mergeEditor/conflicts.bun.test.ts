/* SPDX-License-Identifier: MIT */

import { expect, test } from 'bun:test';

import { parseConflicts, resolveConflict } from '../../../../src/vs/workbench/contrib/mergeEditor/browser/mergeMarkers/conflicts.js';

function parse(lines: string[]) {
    return parseConflicts(lines.map((text, index) => ({ text, line: index + 1 })));
}

test('accepting both excludes the shared ancestor and preserves line endings', () => {
    const lines = ['before', '<<<<<<< HEAD', 'local', '||||||| base', 'ancestor', '=======', 'remote', '>>>>>>> branch', 'after'];
    const [change] = parse(lines);
    const read = (from: number, to: number) => lines.slice(from - 1, to - 1).map(line => line + '\r\n').join('');
    expect(resolveConflict(change, 'both', read)).toBe('local\r\nremote\r\n');
    expect(resolveConflict(change, 'current', read)).toBe('local\r\n');
    expect(resolveConflict(change, 'incoming', read)).toBe('remote\r\n');
});

test('empty sides and custom marker lengths work for consecutive conflicts', () => {
    const lines = ['<<<<<<<< ours', '========', 'added', '>>>>>>>> theirs', '<<<<<<< ours', 'deleted', '=======', '>>>>>>> theirs'];
    const [first, second] = parse(lines);
    const read = (from: number, to: number) => lines.slice(from - 1, to - 1).join('\n');
    expect(resolveConflict(first, 'current', read)).toBe('');
    expect(resolveConflict(first, 'incoming', read)).toBe('added');
    expect(resolveConflict(second, 'incoming', read)).toBe('');
    expect(resolveConflict(second, 'current', read)).toBe('deleted');
});

test('ambiguous or incomplete markers never produce a destructive edit', () => {
    expect(parse(['<<<<<<< a', '<<<<<<< b', '=======', '>>>>>>> c', '=======', '>>>>>>> d'])).toEqual([]);
    expect(parse(['<<<<<<< a', '=======', '=======', '>>>>>>> b'])).toEqual([]);
    expect(parse(['<<<<<<< a', '=======', '>>>>>>>> b'])).toEqual([]);
    expect(parse(['<<<<<<< a', '======='])).toEqual([]);
});
