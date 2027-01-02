/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const ansiStart = '\u001b\\[';
export function formatStackTrace(
    stack: string,
    trustHtml: boolean
): { formattedStack: string; errorLocation?: string } {
    let cleaned: string;
    // Ansi colors are described here:
    // https://en.wikipedia.org/wiki/ANSI_escape_code under the SGR section

    // Remove background colors. The ones from IPython don't work well with
    // themes 40-49 sets background color
    cleaned = stack.replace(new RegExp(String.raw`${ansiStart}4\dm`, 'g'), '');
    cleaned = cleaned.replace(new RegExp(String.raw`(?<=${ansiStart}[\d;]*?);4\d(?=m)`, 'g'), '');

    // Also remove specific foreground colors (38 is the ascii code for picking one) (they don't translate either)
    // Turn them into default foreground
    cleaned = cleaned.replace(new RegExp(String.raw`${ansiStart}38;.*?\d+m`, 'g'), '\u001b[39m');

    // Turn all foreground colors after the --> to default foreground
    cleaned = cleaned.replace(/(;32m[ ->]*?)(\d+)(.*)\n/g, (_s, prefix: string, num: string, suffix: string) => {
        suffix = suffix.replace(new RegExp(String.raw`${ansiStart}3\d+m`, 'g'), '\u001b[39m');
        return `${prefix}${num}${suffix}\n`;
    });

    if (isIpythonStackTrace(cleaned) && trustHtml) {
        return linkifyStack(cleaned);
    }

    return { formattedStack: cleaned };
}

const formatSequence = new RegExp(String.raw`${ansiStart}.+?m`, 'g');
const fileRegex = new RegExp(String.raw`File\s+(?:${ansiStart}.+?m)?(.+):(\d+)`);
// look for the "--->" before a line number
const lineNumberRegex = new RegExp(String.raw`(-+>(?:${ansiStart}[\d;]*m|\s)*)(\d+)(.*)`);
// just capturing parts of "Cell In[3], line 2" with lots of formatting in between
const cellRegex = new RegExp(
    String.raw`^(?<prefix>(?:${ansiStart}[\d;]*m|\s)*Cell(?:${ansiStart}[\d;]*m|\s)*In(?:${ansiStart}[\d;]*m|\s)*\[(?<executionCount>\d+)\](?:${ansiStart}[\d;]*m|\s|,)+)(?<lineLabel>line (?<lineNumber>\d+))[^\n]*$`,
    'm'
);
// older versions of IPython ~8.3.0
const inputRegex = new RegExp(
    String.raw`(?<prefix>Input\s+?(?:${ansiStart}.+?m)(?<cellLabel>In\s*\[(?<executionCount>\d+)\]))(?<postfix>.*)`
);

function isIpythonStackTrace(stack: string) {
    return cellRegex.test(stack) || inputRegex.test(stack) || fileRegex.test(stack);
}

function stripFormatting(text: string) {
    return text.replace(formatSequence, '').trim();
}

type cellLocation = { kind: 'cell'; path: string };
type fileLocation = { kind: 'file'; path: string };

type location = cellLocation | fileLocation;

function linkifyStack(stack: string): { formattedStack: string; errorLocation?: string } {
    const lines = stack.split('\n');

    let fileOrCell: location | undefined;
    let locationLink = '';

    for (const [i, original] of lines.entries()) {
        if (fileRegex.test(original)) {
            const fileMatch = original.match(fileRegex);
            fileOrCell = { kind: 'file', path: stripFormatting(fileMatch![1]) };

            continue;
        } else if (cellRegex.test(original)) {
            fileOrCell = {
                kind: 'cell',
                path: stripFormatting(
                    original.replace(cellRegex, 'vscode-notebook-cell:?execution_count=$<executionCount>')
                )
            };
            const link = original.replace(
                cellRegex,
                `<a href='${fileOrCell.path}&line=$<lineNumber>'>line $<lineNumber></a>`
            );
            lines[i] = original.replace(cellRegex, `$<prefix>${link}`);
            locationLink = locationLink || link;

            continue;
        } else if (inputRegex.test(original)) {
            fileOrCell = {
                kind: 'cell',
                path: stripFormatting(
                    original.replace(inputRegex, 'vscode-notebook-cell:?execution_count=$<executionCount>')
                )
            };
            const link = original.replace(inputRegex, `<a href='${fileOrCell.path}'>$<cellLabel></a>`);
            lines[i] = original.replace(inputRegex, `Input ${link}$<postfix>`);

            continue;
        } else if (!fileOrCell || original.trim() === '') {
            // we don't have a location, so don't linkify anything
            fileOrCell = undefined;

            continue;
        } else if (lineNumberRegex.test(original)) {
            lines[i] = original.replace(lineNumberRegex, (_s, prefix, num, suffix) => {
                return fileOrCell?.kind === 'file'
                    ? `${prefix}<a href='${fileOrCell?.path}:${num}'>${num}</a>${suffix}`
                    : `${prefix}<a href='${fileOrCell?.path}&line=${num}'>${num}</a>${suffix}`;
            });

            continue;
        }
    }

    const errorLocation = locationLink;
    return { formattedStack: lines.join('\n'), errorLocation };
}
