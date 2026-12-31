import { createTsDiffComputer, type DiffResult as ComputedDiff, type StringEdit } from '@vscode/diff/core';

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
