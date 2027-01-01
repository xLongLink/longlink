/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isMacintosh } from '@vswork/core/common/platform.js';
import type { Terminal } from '@xterm/xterm';

import type { ITerminalConfiguration } from '@/vs/workbench/contrib/terminal/common/terminal.js';
import '@/vs/workbench/contrib/terminal/browser/xterm/terminalFontRendering.css';

const enum CssClasses {
    Grayscale = 'terminal-font-rendering-grayscale'
}

export function updateTerminalFontRendering(
    terminal: Terminal,
    fontRendering: ITerminalConfiguration['fontRendering']
): void {
    const element = terminal.element;
    if (!element) {
        return;
    }

    const grayscale = isMacintosh && fontRendering === 'grayscale';
    if (element.classList.contains(CssClasses.Grayscale) === grayscale) {
        return;
    }
    element.classList.toggle(CssClasses.Grayscale, grayscale);

    // This clears glyph bitmaps, but xterm's cached Canvas2D font state can still retain the previous policy.
    terminal.clearTextureAtlas();
}
