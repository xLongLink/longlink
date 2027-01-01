/* SPDX-License-Identifier: MIT */

import { html, LitElement } from '@/ui/base/lit.js';
import { navigationButton } from '@/ui/navigation.js';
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
        const buttons = this.querySelectorAll<HTMLButtonElement>(':scope > button:enabled:not([hidden])');
        navigationButton(event, buttons, 'horizontal')?.focus();
    }
}

customElements.define('x-toolbar', Toolbar);
