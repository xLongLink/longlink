/* SPDX-License-Identifier: MIT */

import { html } from '@vswork/core/browser/lit.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import type { ThemeIcon } from '@vswork/core/common/themables.js';
import { localize } from '@vswork/core/nls.js';
import {
    type BrowserHistory,
    browserUrl,
    invalidUrl
} from '@vswork/workbench/contrib/browserView/common/simpleBrowser.js';

import { EditorElement } from '@/ui/element.js';
import '@/ui/icon.js';
import '@/ui/toolbar.js';

export class BrowserToolbar extends EditorElement {
    static override properties = { history: { attribute: false, hasChanged: () => true } };
    declare history?: BrowserHistory;
    navigate!: (target?: URL | -1 | 1) => void;
    openExternal!: (url: URL) => void;

    private get address() {
        return this.querySelector('input')!;
    }

    override async focus() {
        await this.updateComplete;
        if (!this.isConnected) return;
        this.address.focus();
        this.address.select();
    }

    protected override updated() {
        this.address.setCustomValidity('');
        this.address.value = this.history?.current ?? '';
    }

    private submit(event: SubmitEvent) {
        event.preventDefault();
        const url = browserUrl(this.address.value);
        if (url) return this.navigate(url);
        this.address.setCustomValidity(invalidUrl);
        this.address.reportValidity();
    }

    protected override render() {
        const button = (icon: ThemeIcon, label: string, run: () => void, enabled = true) =>
            html` <button
                type="button"
                class="icon"
                title=${label}
                aria-label=${label}
                ?disabled=${!enabled}
                @click=${run}
            >
                <x-icon name=${icon.id}></x-icon>
            </button>`;
        return html` <form @submit=${this.submit}>
            <x-toolbar class="x:bg-panel x:px-2 x:py-1.5" aria-label=${localize('navigation', 'Browser navigation')}>
                ${button(Codicon.arrowLeft, localize('back', 'Back'), () => this.navigate(-1), !!this.history?.canGoBack)}
                ${button(Codicon.arrowRight, localize('forward', 'Forward'), () => this.navigate(1), !!this.history?.canGoForward)}
                ${button(Codicon.refresh, localize('reload', 'Reload'), () => this.navigate())}
                <input
                    type="url"
                    class="x:flex-1"
                    required
                    aria-label=${localize('address', 'Address')}
                    @input=${() => this.address.setCustomValidity('')}
                />
                ${button(Codicon.linkExternal, localize('external', 'Open in Browser'), () => {
                    const url = browserUrl(this.address.value);
                    if (url) this.openExternal(url);
                })}
            </x-toolbar>
        </form>`;
    }
}

customElements.define('x-browser-toolbar', BrowserToolbar);
