import { createTsDiffComputer, type DiffResult as ComputedDiff, type StringEdit } from '@vscode/diff/core';
import { diffArrays } from 'diff';

import type { DiffRequest, DiffResult } from './protocol';

const computer = createTsDiffComputer();

function offsets(edit: StringEdit | ComputedDiff['edits'], left: number, right: number, ignoreTrimWhitespace = false) {
    const changes: DiffResult['changes'] = [];
    let delta = right - left;
    for (const replacement of edit.replacements) {
        const start = left + replacement.range.start;
        const end = left + replacement.range.endExclusive;
        const target = start + delta;
        const next = target + replacement.newText.length;
        delta = next - end;
        if (ignoreTrimWhitespace && 'data' in replacement && replacement.data.isTrimWhitespaceChange) continue;
        changes.push([start, end, target, next]);
    }
    return changes;
}

export function compare(input: DiffRequest): DiffResult {
    if ('notebook' in input) {
        const parts = diffArrays(input.original, input.modified, { timeout: 250 });
        if (!parts) return { quitEarly: true, changes: [[0, input.original.length, 0, input.modified.length]], moves: [] };
        const changes: DiffResult['changes'] = [];
        let left = 0;
        let right = 0;
        for (const part of parts) {
            if (!part.added && !part.removed) {
                left += part.count;
                right += part.count;
                continue;
            }
            const last = changes.at(-1);
            if (!last || last[1] !== left || last[3] !== right) changes.push([left, left, right, right]);
            const change = changes[changes.length - 1];
            if (part.added) right += part.count;
            else left += part.count;
            change[1] = left;
            change[3] = right;
        }
        return { quitEarly: false, changes, moves: [] };
    }
    if (input.original === input.modified) return { quitEarly: false, changes: [], moves: [] };
    const result = computer.computeDiff(input.original, input.modified, {
        maxComputationTimeMs: Math.min(input.maxComputationTimeMs || 250, 250),
        computeMoves: input.computeMoves,
        extendToSubwords: input.extendToSubwords
    });
    return {
        quitEarly: result.hitTimeout,
        changes: offsets(result.edits, 0, 0, input.ignoreTrimWhitespace),
        moves: result.moves.map(({ range: { original, modified }, innerEdit }) => ({
            range: [original.start, original.endExclusive, modified.start, modified.endExclusive],
            changes: offsets(innerEdit, original.start, modified.start)
        }))
    };
}
