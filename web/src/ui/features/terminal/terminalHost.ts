/* SPDX-License-Identifier: MIT */

import type { XtermTerminal } from '@/vs/workbench/contrib/terminal/browser/xterm/xtermTerminal.js';

export class TerminalHost {
    readonly element: HTMLElement & { xterm?: XtermTerminal['raw'] } = document.createElement('div');

    constructor() {
        this.element.className = 'terminal-wrapper';
    }

    open(container: HTMLElement, xterm: XtermTerminal): HTMLElement {
        const host = document.createElement('div');
        host.className = 'terminal-xterm-host';
        this.element.appendChild(host);
        container.appendChild(this.element);
        this.element.xterm = xterm.raw;
        return xterm.attachToElement(host);
    }
}
