/* SPDX-License-Identifier: MIT */

export function completionSpan(line: string, cursor: number, kind: 'variable' | 'context' | 'override' | 'language') {
    const before = line.slice(0, cursor);
    const after = line.slice(cursor);
    let start = cursor;
    let end = cursor;
    if (kind === 'variable') {
        const variable = /\$(?:\{[^"}$]*)?$/.exec(before);
        if (variable) {
            start = variable.index;
            end += /^[\w.:-]*\}?/.exec(after)![0].length;
        }
    } else if (kind === 'context') {
        start -= /[\w.-]*$/.exec(before)![0].length;
        end += /^[\w.-]*/.exec(after)![0].length;
    } else if (kind === 'override') {
        start = before.lastIndexOf('[');
        end += /^[\w.-]*\]?/.exec(after)![0].length;
    } else {
        start = before.lastIndexOf('"') + 1;
        end += /^[^"]*/.exec(after)![0].length;
    }
    return { start, end };
}
