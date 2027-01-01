/* SPDX-License-Identifier: MIT */

import { html, type TemplateResult } from '@vswork/core/browser/lit.js';

import { EditorElement } from '@/ui/element.js';
import { navigationIndex } from '@/ui/navigation.js';

export interface Tab {
    label: string;
    content: TemplateResult | Node | string;
}

let nextId = 0;

export class Tabs extends EditorElement {
    static override properties = { label: { type: String }, tabs: { attribute: false }, selected: { type: Number } };
    declare label: string;
    tabs: readonly Tab[] = [];
    selected = 0;
    private readonly tabId = `x-tabs-${++nextId}`;

    protected override willUpdate() {
        if (!this.tabs[this.selected]) this.selected = 0;
    }

    private select(index: number) {
        if (index === this.selected) return;
        this.selected = index;
        this.dispatchEvent(new Event('change', { bubbles: true }));
    }

    private moveFocus(event: KeyboardEvent) {
        const next = navigationIndex(event, this.selected, this.tabs.length, 'horizontal');
        if (next === undefined) return;
        this.select(next);
        this.querySelector<HTMLButtonElement>(`#${this.tabId}-${next}`)?.focus();
    }

    protected override render() {
        return html` <div
                class="x-ui x:flex x:overflow-x-auto"
                role="tablist"
                aria-label=${this.label}
                @keydown=${this.moveFocus}
            >
                ${this.tabs.map(
                    (tab, index) =>
                        html` <button
                            type="button"
                            role="tab"
                            id="${this.tabId}-${index}"
                            class="x:rounded-none x:whitespace-nowrap x:bg-transparent x:text-foreground x:aria-selected:[box-shadow:inset_0_-2px_var(--vscode-focusBorder)]"
                            aria-controls="${this.tabId}-panel-${index}"
                            aria-selected=${this.selected === index}
                            tabindex=${this.selected === index ? 0 : -1}
                            @click=${() => this.select(index)}
                        >
                            ${tab.label}
                        </button>`
                )}
            </div>
            ${this.tabs.map(
                (tab, index) =>
                    html` <div
                        role="tabpanel"
                        tabindex="0"
                        id="${this.tabId}-panel-${index}"
                        aria-labelledby="${this.tabId}-${index}"
                        ?hidden=${this.selected !== index}
                    >
                        ${tab.content}
                    </div>`
            )}`;
    }
}

customElements.define('x-tabs', Tabs);
