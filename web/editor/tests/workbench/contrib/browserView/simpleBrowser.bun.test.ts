/* SPDX-License-Identifier: MIT */

import { expect, test } from 'bun:test';

import {
    BrowserHistory,
    browserUrl,
    isLocalBrowserUrl
} from '../../../../../src/vs/workbench/contrib/browserView/common/simpleBrowser.js';

test('browser navigation rejects executable, local-file and credential-bearing addresses', () => {
    for (const url of [
        'javascript:alert(1)',
        'data:text/html,hello',
        'file:///etc/hosts',
        '/relative',
        'https://a:b@localhost/'
    ]) {
        expect(browserUrl(url)).toBeUndefined();
    }
    expect(browserUrl('https://example.com/a?x=a%2Fb#b')?.href).toBe('https://example.com/a?x=a%2Fb#b');
});

test('only loopback and local bind addresses opt into the Simple Browser opener', () => {
    expect(isLocalBrowserUrl('http://[0:0:0:0:0:0:0:1]:3000')).toBe(true);
    expect(isLocalBrowserUrl('http://localhost:5173/path')).toBe(true);
    expect(isLocalBrowserUrl('http://localhost.example.com')).toBe(false);
    expect(isLocalBrowserUrl('https://localhost@other.example')).toBe(false);
});

test('reloading preserves forward history, navigating elsewhere replaces it', () => {
    const history = new BrowserHistory(new URL('https://example.com/a'));
    history.visit(new URL('https://example.com/b'));
    history.move(-1);
    history.visit(new URL(history.current));
    expect(history.canGoForward).toBe(true);
    history.move(1);
    expect(history.current).toBe('https://example.com/b');
    history.move(-1);
    history.visit(new URL('https://example.com/c'));
    expect(history.canGoForward).toBe(false);
    history.move(-1);
    expect(history.current).toBe('https://example.com/a');
    expect(history.canGoBack).toBe(false);
});
