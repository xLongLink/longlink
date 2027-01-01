/* SPDX-License-Identifier: MIT */

import { html, type TemplateResult } from '@vswork/core/browser/lit.js';
import { localize } from '@vswork/core/nls.js';

import { EditorElement } from '@/ui/element.js';
import '@/ui/icon.js';

export class Dialog extends EditorElement {
    static override properties = { heading: { type: String }, content: { attribute: false } };
    declare heading: string;
    declare content: TemplateResult | Node | string;

    async showModal() {
        await this.updateComplete;
        if (!this.isConnected) return;
        const dialog = this.querySelector('dialog')!;
        dialog.returnValue = '';
        dialog.showModal();
    }

    protected override render() {
        const close = localize('close', 'Close');
        return html` <dialog
            class="x-ui x:rounded-[6px] x:bg-panel x:text-foreground x:p-4 x:max-w-[90vw] x:border-none"
            aria-label=${this.heading}
            @close=${(event: Event) => {
                const dialog = event.currentTarget as HTMLDialogElement;
                this.dispatchEvent(new CustomEvent('close', { detail: dialog.returnValue }));
            }}
        >
            <header class="x:flex x:items-center x:justify-between x:gap-4 x:mb-3">
                <strong>${this.heading}</strong>
                <button
                    type="button"
                    class="icon"
                    aria-label=${close}
                    title=${close}
                    @click=${() => this.querySelector('dialog')!.close()}
                >
                    <x-icon name="close"></x-icon>
                </button>
            </header>
            ${this.content}
        </dialog>`;
    }
}

customElements.define('x-dialog', Dialog);
