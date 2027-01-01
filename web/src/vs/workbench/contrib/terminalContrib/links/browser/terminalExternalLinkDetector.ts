/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { IBufferLine, Terminal } from '@xterm/xterm';

import { ITerminalExternalLinkProvider } from '@/vs/workbench/contrib/terminal/browser/terminal.js';
import { ITerminalLinkDetector, ITerminalSimpleLink, OmitFirstArg } from '@/vs/workbench/contrib/terminalContrib/links/browser/links.js';
import { TerminalLinkLine } from '@/vs/workbench/contrib/terminalContrib/links/browser/terminalLinkHelpers.js';

export class TerminalExternalLinkDetector implements ITerminalLinkDetector {
    readonly maxLinkLength = 2000;

    constructor(
        readonly id: string,
        readonly xterm: Terminal,
        private readonly _provideLinks: OmitFirstArg<ITerminalExternalLinkProvider['provideLinks']>
    ) {}

    async detect(lines: IBufferLine[], startLine: number): Promise<ITerminalSimpleLink[]> {
        const linkLine = new TerminalLinkLine(lines, this.xterm.cols, startLine);
        const { text } = linkLine;
        if (text === '' || text.length > this.maxLinkLength) {
            return [];
        }

        const externalLinks = await this._provideLinks(text);
        if (!externalLinks) {
            return [];
        }

        const result = externalLinks.map((link) => {
            const bufferRange = linkLine.getBufferRange({
                startColumn: link.startIndex + 1,
                startLineNumber: 1,
                endColumn: link.startIndex + link.length + 1,
                endLineNumber: 1
            });
            const matchingText = text.substring(link.startIndex, link.startIndex + link.length) || '';

            const l: ITerminalSimpleLink = {
                text: matchingText,
                label: link.label,
                bufferRange,
                type: { id: this.id },
                activate: link.activate.bind(link)
            };
            return l;
        });

        return result;
    }
}
