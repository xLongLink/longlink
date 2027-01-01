/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { renderAsPlaintext } from '@vswork/core/browser/markdownRenderer.js';
import { IMarkdownString } from '@vswork/core/common/htmlContent.js';
import { IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { forAnsiStringParts, GraphemeIterator, removeAnsiEscapeCodes } from '@vswork/core/common/strings.js';
import '@/vs/workbench/contrib/testing/browser/media/testMessageColorizer.css';
import { CodeEditorWidget } from '@vswork/editor/browser/widget/codeEditor/codeEditorWidget.js';
import { Position } from '@vswork/editor/common/core/position.js';
import { Range } from '@vswork/editor/common/core/range.js';

const colorAttrRe = /^\[([0-9]+)m$/;

const prefix = 'tstm-ansidec-';
const Classes = {
    ForegroundPrefix: prefix + 'fg',
    BackgroundPrefix: prefix + 'bg',
    Bold: prefix + '1',
    Faint: prefix + '2',
    Italic: prefix + '3',
    Underline: prefix + '4'
} as const;

export const renderTestMessageAsText = (tm: string | IMarkdownString) =>
    typeof tm === 'string' ? removeAnsiEscapeCodes(tm) : renderAsPlaintext(tm);

/**
 * Applies decorations based on ANSI styles from the test message in the editor.
 * ANSI sequences are stripped from the text displayed in editor, and this
 * re-applies their colorization.
 *
 * This uses decorations rather than language features because the string
 * rendered in the editor lacks the ANSI codes needed to actually apply the
 * colorization.
 *
 * Note: does not support TrueColor.
 */
export const colorizeTestMessageInEditor = (message: string, editor: CodeEditorWidget): IDisposable => {
    const decos: string[] = [];

    editor.changeDecorations((changeAccessor) => {
        let start = new Position(1, 1);
        let cls: string[] = [];
        for (const part of forAnsiStringParts(message)) {
            if (part.isCode) {
                const colorAttr = part.str.startsWith('\x1b') ? colorAttrRe.exec(part.str.slice(1))?.[1] : undefined;
                if (!colorAttr) {
                    continue;
                }

                const n = Number(colorAttr);
                if (n === 0) {
                    cls.length = 0;
                } else if (n === 22) {
                    cls = cls.filter((c) => c !== Classes.Bold && c !== Classes.Italic);
                } else if (n === 23) {
                    cls = cls.filter((c) => c !== Classes.Italic);
                } else if (n === 24) {
                    cls = cls.filter((c) => c !== Classes.Underline);
                } else if ((n >= 30 && n <= 39) || (n >= 90 && n <= 99)) {
                    cls = cls.filter((c) => !c.startsWith(Classes.ForegroundPrefix));
                    cls.push(Classes.ForegroundPrefix + colorAttr);
                } else if ((n >= 40 && n <= 49) || (n >= 100 && n <= 109)) {
                    cls = cls.filter((c) => !c.startsWith(Classes.BackgroundPrefix));
                    cls.push(Classes.BackgroundPrefix + colorAttr);
                } else {
                    cls.push(prefix + colorAttr);
                }
            } else {
                let line = start.lineNumber;
                let col = start.column;

                const graphemes = new GraphemeIterator(part.str);
                for (let i = 0; !graphemes.eol(); i += graphemes.nextGraphemeLength()) {
                    if (part.str[i] === '\n') {
                        line++;
                        col = 1;
                    } else {
                        col++;
                    }
                }

                const end = new Position(line, col);
                if (cls.length) {
                    decos.push(
                        changeAccessor.addDecoration(Range.fromPositions(start, end), {
                            inlineClassName: cls.join(' '),
                            description: 'test-message-colorized'
                        })
                    );
                }
                start = end;
            }
        }
    });

    return toDisposable(() => editor.removeDecorations(decos));
};
