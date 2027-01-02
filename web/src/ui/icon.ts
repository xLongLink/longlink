/* SPDX-License-Identifier: MIT */

import { ThemeIcon } from '@/base/common/themables.js';
import { html } from '@/ui/base/lit.js';
import { EditorElement } from '@/ui/element.js';

export class Icon extends EditorElement {
    static override properties = { name: { type: String } };
    declare name: string;

    override connectedCallback() {
        super.connectedCallback();
        this.classList.add('x:inline-flex', 'x:align-middle', 'x:pointer-events-none');
    }

    protected override render() {
        return html`<span aria-hidden="true" class=${ThemeIcon.asClassName({ id: this.name })}></span>`;
    }
}

customElements.define('x-icon', Icon);
