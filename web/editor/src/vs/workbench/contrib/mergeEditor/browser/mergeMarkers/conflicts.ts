/* SPDX-License-Identifier: MIT */

export interface Conflict {
    start: number;
    base?: number;
    separator: number;
    end: number;
}

export function parseConflicts(lines: Iterable<{ line: number; text: string }>): Conflict[] {
    const conflicts: Conflict[] = [];
    let start = 0;
    let separator = 0;
    let base: number | undefined;
    let width = 0;
    let depth = 0;
    for (const { line, text } of lines) {
        const marker = /^(<{7,}|>{7,}|\|{7,}|={7,})(?:\s|$)/.exec(text)?.[1];
        if (!marker) continue;
        if (marker[0] === '<') {
            if (++depth > 1) {
                // Never apply a partial edit to nested markers.
                start = 0;
                continue;
            }
            start = line;
            width = marker.length;
            base = undefined;
            separator = 0;
        } else if (marker[0] === '>') {
            if (!depth || --depth) continue;
            if (start && separator && marker.length === width) conflicts.push({ start, base, separator, end: line });
            start = 0;
        } else if (start && marker.length === width) {
            if (separator) start = 0;
            else if (marker[0] === '=') separator = line;
            else base ??= line;
        }
    }
    return conflicts;
}

export function resolveConflict(
    conflict: Conflict,
    side: 'current' | 'incoming' | 'both',
    read: (start: number, endExclusive: number) => string
) {
    const { start, base, separator, end } = conflict;
    return (side === 'incoming' ? '' : read(start + 1, base ?? separator)) +
        (side === 'current' ? '' : read(separator + 1, end));
}
