/* SPDX-License-Identifier: MIT */

import { localize } from '@vswork/core/nls.js';

export const invalidUrl = localize('invalidUrl', 'Enter an HTTP or HTTPS URL without credentials.');

export function browserUrl(value: unknown): URL | undefined {
    if (typeof value !== 'string') return;
    const url = URL.parse(value);
    if (url && (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) return url;
    return;
}

export function isLocalBrowserUrl(value: string): boolean {
    const url = browserUrl(value);
    return !!url && ['localhost', '127.0.0.1', '0.0.0.0', '[::1]', '[::]'].includes(url.hostname);
}

export class BrowserHistory {
    private readonly urls: string[];
    private index = 0;

    constructor(url: URL) {
        this.urls = [url.href];
    }

    get current() {
        return this.urls[this.index];
    }
    get canGoBack() {
        return this.index > 0;
    }
    get canGoForward() {
        return this.index + 1 < this.urls.length;
    }

    visit(url: URL) {
        if (url.href === this.current) return;
        this.urls.splice(++this.index, Infinity, url.href);
    }

    move(direction: -1 | 1) {
        if (direction === -1 ? this.canGoBack : this.canGoForward) this.index += direction;
    }
}
