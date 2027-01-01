/* SPDX-License-Identifier: MIT */

import { html, LitElement } from '@vswork/core/browser/lit.js';

import { navigationIndex } from '@/ui/navigation.js';
import '@/ui/styles.css';

export class Toolbar extends LitElement {
    override connectedCallback() {
        super.connectedCallback();
        this.role = 'toolbar';
        this.classList.add('x-ui', 'x:flex', 'x:gap-1');
    }

    protected override render() {
        return html`<slot @keydown=${this.moveFocus}></slot>`;
    }

    private moveFocus(event: KeyboardEvent) {
        const buttons = Array.from(this.querySelectorAll<HTMLButtonElement>(':scope > button:enabled:not([hidden])'));
        const index = buttons.findIndex((button) => button === event.target);
        if (index < 0) return;
        const next = navigationIndex(event, index, buttons.length, 'horizontal');
        if (next !== undefined) buttons[next].focus();
    }
}

customElements.define('x-toolbar', Toolbar);
