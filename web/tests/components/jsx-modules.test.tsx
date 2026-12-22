// @vitest-environment happy-dom
import { createHash } from 'node:crypto';
import type { MessagePort } from 'node:worker_threads';

import { act } from 'react';
import { useLocation } from 'react-router';
import { expect, it, vi } from 'vitest';

import { ApiErrorContext } from '@/lib/errors';
import { JsxView } from '@/views/host/jsx-view';

import { withMounted } from '../render';
import { scriptUrl } from '../urls';
import { connectFrame, prepareFrame } from './sandbox-fixture';

function Location() {
    const location = useLocation();
    return (
        <output>
            {location.pathname}
            {location.search}
            {location.hash}
        </output>
    );
}

function moduleTransport(version: string) {
    const module = 'export const value = "Solution-owned";';
    const digest = createHash('sha256').update(module).digest('hex');
    const modules = {
        'entry.js': digest,
        'stale.js': digest,
        ...Object.fromEntries(Array.from({ length: 128 }, (_value, index) => [`module-${index}.js`, digest]))
    };
    const cachedModules = new Map<string, string>();
    const fetched: string[] = [];
    const load = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const request = input instanceof Request ? input : new Request(input);
        const { pathname, searchParams } = new URL(request.url);
        fetched.push(pathname);

        if (searchParams.get('v') !== version) throw new Error('Unexpected runtime version');
        if (pathname === '/proxy/views/entry.js' || /^\/proxy\/views\/module-\d+\.js$/u.test(pathname))
            return new Response(module);
        if (pathname === '/proxy/views/stale.js') {
            return new Response(
                fetched.filter((path) => path === '/proxy/views/stale.js').length === 1
                    ? 'export const value = "wrong deployment";'
                    : module
            );
        }
        throw new Error('Unexpected asset request');
    });
    return {
        module,
        modules,
        cachedModules,
        fetched,
        load,
        [Symbol.dispose]() {
            load.mockRestore();
        }
    };
}

type Transport = ReturnType<typeof moduleTransport>;

function expectIsolation(frame: HTMLIFrameElement, fetched: string[]) {
    expect(frame.sandbox.toString()).not.toContain('allow-same-origin');
    expect(frame.srcdoc).toContain(
        'connect-src data: https://basemaps.cartocdn.com https://tiles.basemaps.cartocdn.com;'
    );
    expect(frame.srcdoc).toContain('worker-src data:;');
    expect(frame.srcdoc).toContain('media-src blob:;');
    expect(frame.srcdoc).toContain("frame-src 'none';");
    expect(frame.srcdoc).not.toContain('https://unpkg.com');
    expect(frame.srcdoc).not.toContain('private source');
    expect(fetched).toEqual([]);
}

async function checkModules(messagePort: MessagePort, { module, fetched }: Transport) {
    for (const [id, path, expected] of [
        [0, 'entry.js', { id: 0, source: module }],
        [1, 'stale.js', { id: 1, error: 'Solution module unavailable' }],
        [2, '../another-solution/entry.js', { id: 2, error: 'Solution module unavailable' }]
    ] as const) {
        const reply = Promise.withResolvers<unknown>();
        messagePort.once('message', reply.resolve);
        messagePort.postMessage({ id, path });
        await expect(reply.promise).resolves.toEqual(expected);
    }

    expect(fetched).toEqual(['/proxy/views/entry.js', '/proxy/views/stale.js']);
}

async function fillCache(messagePort: MessagePort, { module, fetched, cachedModules }: Transport) {
    // Act: retry failed integrity, then fill the bounded cache and revisit an evicted module.
    const paths = ['stale.js', 'entry.js', ...Array.from({ length: 128 }, (_value, index) => `module-${index}.js`)];
    for (const [index, path] of [...paths, 'entry.js'].entries()) {
        const id = index + 3;
        const reply = Promise.withResolvers<unknown>();
        messagePort.once('message', reply.resolve);
        messagePort.postMessage({ id, path });
        await expect(reply.promise).resolves.toEqual({ id, source: module });
    }

    // Assert
    expect(cachedModules.size).toBe(128);
    expect(fetched.filter((path) => path === '/proxy/views/entry.js')).toHaveLength(2);
    expect(fetched.filter((path) => path === '/proxy/views/stale.js')).toHaveLength(2);
}

function navigationTransport() {
    const activation = Object.getOwnPropertyDescriptor(navigator, 'userActivation');
    Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { isActive: true } });
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const request = input instanceof Request ? input : new Request(input);
        if (new URL(request.url).pathname === '/proxy/unavailable') {
            return new Response(null, { status: 503 });
        }
        if (new URL(request.url).pathname !== '/proxy/navigation-check') {
            throw new Error(`Unexpected request: ${request.url}`);
        }
        return new Response(null, { status: 204 });
    });
    return {
        open,
        [Symbol.dispose]() {
            open.mockRestore();
            fetch.mockRestore();
            if (activation) Object.defineProperty(navigator, 'userActivation', activation);
            else Reflect.deleteProperty(navigator, 'userActivation');
        }
    };
}

async function blockExternalNavigation(
    port: MessagePort,
    mounted: HTMLElement,
    { open }: ReturnType<typeof navigationTransport>
) {
    // A following request acknowledges that the preceding navigation commands were processed.
    const currentUrl = mounted.querySelector('output')?.textContent;
    const activeReply = Promise.withResolvers<unknown>();
    port.once('message', activeReply.resolve);
    await act(async () => {
        for (const path of [
            'https://docs.example/help',
            scriptUrl,
            'data:text/html,unsafe',
            'https://user:password@example.com/private',
            '//user@example.com/private',
            '//[',
            '//docs.example/help'
        ]) {
            port.postMessage({ type: 'navigate', path });
        }
        port.postMessage({ type: 'request', id: 11, path: 'navigation-check', method: 'GET' });
        await expect(activeReply.promise).resolves.toEqual({ id: 11, ok: true, data: null });
    });
    expect(open).not.toHaveBeenCalled();
    expect(mounted.querySelector('output')?.textContent).toBe(currentUrl);
}

async function expectRequestFailure(port: MessagePort, reportError: ReturnType<typeof vi.fn>) {
    const failureReply = Promise.withResolvers<unknown>();
    port.once('message', failureReply.resolve);
    await act(async () => {
        port.postMessage({ type: 'request', id: 12, path: 'unavailable', method: 'GET' });
        await expect(failureReply.promise).resolves.toEqual({
            id: 12,
            ok: false,
            error: 'The server could not complete the request. Please try again.'
        });
    });
    expect(reportError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
            status: 503,
            message: 'The server could not complete the request. Please try again.'
        })
    );
}

it('keeps execution isolated and transfers only verified Solution modules', async () => {
    // Exercise the real handshake and integrity checks, replacing only the HTTP transport.
    const script = '/* Solution bootstrap */';
    const styles = '';
    const version = 'a'.repeat(64);
    const reportError = vi.fn<(error: unknown) => void>();
    using transport = moduleTransport(version);
    const { modules, cachedModules } = transport;
    await withMounted(
        <ApiErrorContext value={reportError}>
            <JsxView
                source="private source"
                params={{}}
                requestBaseUrl="/proxy/"
                navigationBaseUrl="/"
                runtime={{ version, modules }}
                kernel={{ script, styles, modules: cachedModules }}
            />
            <Location />
        </ApiErrorContext>,
        async (mounted) => {
            using prepared = await prepareFrame(mounted);
            const { port, messagePort } = await connectFrame(prepared);
            expectIsolation(prepared.frame, transport.fetched);
            await checkModules(messagePort, transport);
            await fillCache(messagePort, transport);
            transport.load.mockRestore();
            using navigation = navigationTransport();
            await blockExternalNavigation(port, mounted, navigation);
            await expectRequestFailure(port, reportError);
        }
    );
});
