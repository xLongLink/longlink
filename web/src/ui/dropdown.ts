/* SPDX-License-Identifier: MIT */

import { html } from '@/ui/base/lit.js';
import { EditorElement } from '@/ui/element.js';
import { navigationButton } from '@/ui/navigation.js';
import '@/ui/icon.js';

export interface DropdownAction {
    label: string;
    disabled?: boolean;
    run(): void;
}

let nextId = 0;

export class Dropdown extends EditorElement {
    static override properties = { label: { type: String }, actions: { attribute: false } };
    declare label: string;
    actions: readonly DropdownAction[] = [];
    private readonly menuId = `x-menu-${++nextId}`;

    private moveFocus(event: KeyboardEvent) {
        const buttons = this.querySelectorAll<HTMLButtonElement>('[role=menuitem]:enabled');
        const next = navigationButton(event, buttons, 'vertical');
        if (!next) return;
        if (!this.querySelector(':popover-open')) this.querySelector('button')!.click();
        next.focus();
    }

    protected override render() {
        const first = this.actions.findIndex((action) => !action.disabled);
        return html` <div class="x-ui x:inline-flex" @keydown=${this.moveFocus}>
            <button
                type="button"
                class="secondary"
                aria-haspopup="menu"
                popovertarget=${this.menuId}
                ?disabled=${first < 0}
            >
                ${this.label} <x-icon name="chevron-down"></x-icon>
            </button>
            <div
                id=${this.menuId}
                popover="auto"
                role="menu"
                aria-label=${this.label}
                class="x:inset-auto x:m-0 x:p-1 x:bg-menu x:text-menu-text x:rounded-[4px] x:border-none x:[position-area:bottom_span-right] x:[position-try-fallbacks:flip-block,flip-inline]"
            >
                ${this.actions.map(
                    (action, index) =>
                        html` <button
                            type="button"
                            role="menuitem"
                            class="x:block x:w-full x:text-left x:bg-transparent x:text-menu-text"
                            ?disabled=${action.disabled}
                            ?autofocus=${index === first}
                            @click=${(event: MouseEvent) => {
                                (event.currentTarget as HTMLElement).parentElement!.hidePopover();
                                this.querySelector('button')!.focus();
                                action.run();
                            }}
                        >
                            ${action.label}
                        </button>`
                )}
            </div>
        </div>`;
    }
}

customElements.define('x-dropdown', Dropdown);
