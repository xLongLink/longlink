/* SPDX-License-Identifier: MIT */

import type { Conflict } from './protocol';

export function parseConflicts(markers: { line: number; text: string }[]): Conflict[] {
    const conflicts: Conflict[] = [];
    let start = 0;
    let separator = 0;
    let base: number | undefined;
    let width = 0;
    let depth = 0;
    for (const { line, text } of markers) {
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
