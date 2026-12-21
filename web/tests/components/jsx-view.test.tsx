// @vitest-environment happy-dom
import { act } from 'react';
import { noop } from 'es-toolkit';
import * as host from '@/views/host';
import { withMounted } from '../render';
import { it, expect, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { ApiErrorContext } from '@/lib/errors';
import * as workers from 'node:worker_threads';
import { JsxView } from '@/views/host/jsx-view';
import { useLocation, useNavigate } from 'react-router';

it.each([false, true])('revokes allocated capabilities for failed transfer=%s', async (failTransfer) => {
    // Arrange
    const script = '/* Capability lifecycle bootstrap */';
    const modules = { 'entry.js': 'a'.repeat(64) };
    const version = 'a'.repeat(64);
    const NativeMessageChannel = globalThis.MessageChannel;
    const channels: MessageChannel[] = [];
    const closed: { mockRestore: () => void }[] = [];
    const messageChannel = vi.spyOn(globalThis, 'MessageChannel').mockImplementation(
        class extends NativeMessageChannel {
            public constructor() {
                super();
                channels.push(this);
                closed.push(vi.spyOn(this.port1, 'close'), vi.spyOn(this.port2, 'close'));
            }
        }
    );

    try {
        await withMounted(
            <ApiErrorContext value={vi.fn<() => void>()}>
                <JsxView
                    source=""
                    params={{}}
                    requestBaseUrl="/proxy/"
                    navigationBaseUrl="/"
                    runtime={{ version, modules }}
                    kernel={{ script, styles: '', modules: new Map() }}
                />
            </ApiErrorContext>,
            async (mounted) => {
                await vi.waitFor(async () => {
                    await act(async () => noop());
                    expect(mounted.querySelector('iframe')).not.toBeNull();
                });
                const frame = mounted.querySelector('iframe');
                const contentWindow = frame?.contentWindow;

                if (!frame || !contentWindow) throw new Error('Expected prepared sandbox');
                const session = /__VIEW_SESSION__=(?<session>"[^"]+");/u.exec(frame.srcdoc)?.groups?.session;

                if (session === undefined) throw new Error('Expected bootstrap session');
                const transfer = vi.spyOn(contentWindow, 'postMessage').mockImplementation(() => {
                    if (failTransfer) throw new Error('Capability transfer failed');
                });

                try {
                    // Act
                    await act(async () => {
                        window.dispatchEvent(
                            new MessageEvent('message', {
                                source: contentWindow,
                                origin: 'null',
                                data: JSON.parse(session) as unknown
                            })
                        );
                    });

                    // Assert
                    expect(channels).toHaveLength(2);
                    const calls: readonly (readonly unknown[])[] = transfer.mock.calls;
                    expect(calls[0]?.[2]).toEqual(channels.map((channel) => channel.port2));

                    if (failTransfer) {
                        expect(mounted.querySelector('iframe')).toBeNull();
                        expect(mounted.textContent).toContain('Unable to load this View');
                        for (const close of closed) expect(close).toHaveBeenCalled();
                    } else {
                        for (const close of closed) expect(close).not.toHaveBeenCalled();
                    }
                } finally {
                    transfer.mockRestore();
                }
            }
        );

        for (const close of closed) expect(close).toHaveBeenCalled();
    } finally {
        messageChannel.mockRestore();
        for (const close of closed) close.mockRestore();
    }
});

it('keeps execution isolated and transfers only verified Solution modules', async () => {
    // Exercise the real handshake and integrity checks, replacing only the HTTP transport.
    const script = '/* Solution bootstrap */';
    const styles = '';
    const module = 'export const value = "Solution-owned";';
    const digest = createHash('sha256').update(module).digest('hex');
    const modules = {
        'entry.js': digest,
        'stale.js': digest,
        ...Object.fromEntries(Array.from({ length: 128 }, (_value, index) => [`module-${index}.js`, digest]))
    };
    const cachedModules = new Map<string, string>();
    const version = 'a'.repeat(64);
    const fetched: string[] = [];
    const reportError = vi.fn<(error: unknown) => void>();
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
    const load = vi.spyOn(host, 'load').mockImplementation(async (url) => {
        fetched.push(new URL(url).pathname);

        if (url.includes('/views/entry.js?') || /\/views\/module-\d+\.js\?/u.test(url)) return new Response(module);
        if (url.includes('/views/stale.js?')) {
            return new Response(
                fetched.filter((path) => path === '/proxy/views/stale.js').length === 1
                    ? 'export const value = "wrong deployment";'
                    : module
            );
        }
        throw new Error('Unexpected asset request');
    });

    try {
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
                await vi.waitFor(async () => {
                    await act(async () => noop());
                    expect(mounted.querySelector('iframe')).not.toBeNull();
                });
                const frame = mounted.querySelector('iframe');
                const contentWindow = frame?.contentWindow;

                if (!frame || !contentWindow) throw new Error('Expected prepared sandbox');
                const session = /__VIEW_SESSION__=(?<session>"[^"]+");/u.exec(frame.srcdoc)?.groups?.session;

                if (session === undefined) throw new Error('Expected bootstrap session');
                const transfer = vi.spyOn(contentWindow, 'postMessage').mockImplementation(noop);

                try {
                    const token: unknown = JSON.parse(session);

                    await act(async () => {
                        window.dispatchEvent(
                            new MessageEvent('message', { source: contentWindow, origin: 'null', data: token })
                        );
                    });
                    const calls: readonly (readonly unknown[])[] = transfer.mock.calls;
                    const ports = calls[0]?.[2];
                    const transferred: unknown[] = Array.isArray(ports) ? ports : [];
                    const [port, messagePort] = transferred;
                    if (!(messagePort instanceof workers.MessagePort)) {
                        throw new Error('Expected isolated module transport');
                    }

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

                    // Act: retry failed integrity, then fill the bounded cache and revisit an evicted module.
                    const paths = [
                        'stale.js',
                        'entry.js',
                        ...Array.from({ length: 128 }, (_value, index) => `module-${index}.js`)
                    ];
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

                    load.mockRestore();
                    if (!(port instanceof workers.MessagePort)) throw new Error('Expected command transport');
                    const activation = Object.getOwnPropertyDescriptor(navigator, 'userActivation');
                    Object.defineProperty(navigator, 'userActivation', {
                        configurable: true,
                        value: { isActive: true }
                    });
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

                    try {
                        // A following request acknowledges that the preceding navigation commands were processed.
                        const currentUrl = mounted.querySelector('output')?.textContent;
                        const activeReply = Promise.withResolvers<unknown>();
                        port.once('message', activeReply.resolve);
                        await act(async () => {
                            for (const path of [
                                'https://docs.example/help',
                                'javascript:alert(1)',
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
                    } finally {
                        open.mockRestore();
                        fetch.mockRestore();
                        if (activation) Object.defineProperty(navigator, 'userActivation', activation);
                        else Reflect.deleteProperty(navigator, 'userActivation');
                    }
                } finally {
                    transfer.mockRestore();
                }
            }
        );
    } finally {
        load.mockRestore();
    }
});

it('navigates within the Solution', async () => {
    // Arrange
    const script = '/* Navigation bootstrap */';
    const version = 'a'.repeat(64);

    function Location() {
        return <output>{useLocation().pathname}</output>;
    }

    await withMounted(
        <ApiErrorContext value={vi.fn<() => void>()}>
            <JsxView
                source=""
                params={{}}
                requestBaseUrl="/proxy/"
                navigationBaseUrl="/solutions/orders/"
                runtime={{ version, modules: {} }}
                kernel={{ script, styles: '', modules: new Map() }}
            />
            <Location />
        </ApiErrorContext>,
        async (mounted) => {
            await vi.waitFor(async () => {
                await act(async () => noop());
                expect(mounted.querySelector('iframe')).not.toBeNull();
            });
            const frame = mounted.querySelector('iframe');
            const contentWindow = frame?.contentWindow;

            if (!frame || !contentWindow) throw new Error('Expected prepared sandbox');
            const session = /__VIEW_SESSION__=(?<session>"[^"]+");/u.exec(frame.srcdoc)?.groups?.session;

            if (session === undefined) throw new Error('Expected bootstrap session');
            const transfer = vi.spyOn(contentWindow, 'postMessage').mockImplementation(noop);

            try {
                await act(async () => {
                    window.dispatchEvent(
                        new MessageEvent('message', {
                            source: contentWindow,
                            origin: 'null',
                            data: JSON.parse(session) as unknown
                        })
                    );
                });
                const calls: readonly (readonly unknown[])[] = transfer.mock.calls;
                const ports = calls[0]?.[2];
                const port: unknown = Array.isArray(ports) ? ports[0] : null;
                if (!(port instanceof workers.MessagePort)) {
                    throw new Error('Expected command transport');
                }

                // Act
                port.postMessage({ type: 'navigate', path: '/invoices' });

                // Assert
                await vi.waitFor(async () => {
                    await act(async () => noop());
                    expect(mounted.querySelector('output')?.textContent).toBe('/solutions/orders/invoices');
                });
            } finally {
                transfer.mockRestore();
            }
        }
    );
});

it('updates menu fragments and query keys independently and restores history over the same sandbox channel', async () => {
    // Arrange
    function Navigation() {
        const location = useLocation();
        const navigate = useNavigate();
        return (
            <>
                <output>
                    {location.pathname}
                    {location.search}
                    {location.hash}
                </output>
                <button
                    type="button"
                    onClick={() => {
                        void navigate(-1);
                    }}
                >
                    Back
                </button>
                <button
                    type="button"
                    onClick={() => {
                        void navigate(1);
                    }}
                >
                    Forward
                </button>
            </>
        );
    }

    await withMounted(
        <ApiErrorContext value={vi.fn<() => void>()}>
            <JsxView
                source=""
                params={{}}
                requestBaseUrl="/proxy/"
                navigationBaseUrl="/solutions/orders/"
                runtime={{ version: 'a'.repeat(64), modules: {} }}
                kernel={{ script: '', styles: '', modules: new Map() }}
            />
            <Navigation />
        </ApiErrorContext>,
        async (mounted) => {
            await vi.waitFor(async () => {
                await act(async () => noop());
                expect(mounted.querySelector('iframe')).not.toBeNull();
            });
            const frame = mounted.querySelector('iframe');
            const contentWindow = frame?.contentWindow;
            if (!frame || !contentWindow) throw new Error('Expected prepared sandbox');
            const document = frame.srcdoc;
            const session = /__VIEW_SESSION__=(?<session>"[^"]+");/u.exec(document)?.groups?.session;
            if (session === undefined) throw new Error('Expected bootstrap session');
            const transfer = vi.spyOn(contentWindow, 'postMessage').mockImplementation(noop);

            try {
                await act(async () => {
                    window.dispatchEvent(
                        new MessageEvent('message', {
                            source: contentWindow,
                            origin: 'null',
                            data: JSON.parse(session) as unknown
                        })
                    );
                });
                const calls: readonly (readonly unknown[])[] = transfer.mock.calls;
                const ports = calls[0]?.[2];
                const port: unknown = Array.isArray(ports) ? ports[0] : null;
                if (!(port instanceof workers.MessagePort)) {
                    throw new Error('Expected command transport');
                }
                expect(calls[0]?.[0]).toMatchObject({ hash: '#details' });
                expect(calls[0]?.[0]).not.toHaveProperty('search');
                const hashes: string[] = [];
                const states: { keys: string[]; search: string }[] = [];
                port.on('message', (message: { type: string; search: string; keys: string[]; hash: string }) => {
                    if (message.type === 'menu') hashes.push(message.hash);
                    if (message.type === 'url-state') states.push(message);
                });

                // Act
                port.postMessage({ type: 'url-select', key: 'filter', value: 'private' });
                port.postMessage({ type: 'url-subscribe', keys: ['section', 'inventory'] });

                // Assert
                await vi.waitFor(() =>
                    expect(states.at(-1)).toEqual({
                        type: 'url-state',
                        keys: ['section', 'inventory'],
                        search: 'section=overview'
                    })
                );
                port.postMessage({ type: 'url-select', key: 'section', value: 'a'.repeat(8193) });
                port.postMessage({ type: 'url-select', key: 'section', value: 'bad', extra: true });
                port.postMessage({ type: 'url-subscribe', keys: ['filter&admin'] });
                port.postMessage({ type: 'url-subscribe', keys: ['section', 'inventory'] });
                await vi.waitFor(() => expect(states).toHaveLength(2));
                expect(states.at(-1)).toEqual({
                    type: 'url-state',
                    keys: ['section', 'inventory'],
                    search: 'section=overview'
                });
                port.postMessage({ type: 'url-select', key: 'section', value: 'activity' });
                await vi.waitFor(() =>
                    expect(mounted.querySelector('output')?.textContent).toBe(
                        '/solutions/orders/?filter=open&section=activity#details'
                    )
                );
                port.postMessage({ type: 'url-select', key: 'inventory', value: '{"type":"group","rules":[]}' });
                await vi.waitFor(() =>
                    expect(new URLSearchParams(states.at(-1)?.search).get('inventory')).toBe(
                        '{"type":"group","rules":[]}'
                    )
                );
                port.postMessage({ type: 'url-select', key: 'section', value: null });
                await vi.waitFor(() => expect(new URLSearchParams(states.at(-1)?.search).has('section')).toBe(false));
                expect(new URLSearchParams(states.at(-1)?.search).has('filter')).toBe(false);
                expect(mounted.querySelector('output')?.textContent).toContain('filter=open');
                await act(async () => mounted.querySelectorAll('button')[0]?.click());
                await vi.waitFor(() =>
                    expect(new URLSearchParams(states.at(-1)?.search).get('section')).toBe('activity')
                );
                expect(new URLSearchParams(states.at(-1)?.search).get('inventory')).toBe('{"type":"group","rules":[]}');
                await act(async () => mounted.querySelectorAll('button')[0]?.click());
                await vi.waitFor(() => expect(new URLSearchParams(states.at(-1)?.search).has('inventory')).toBe(false));
                await act(async () => mounted.querySelectorAll('button')[1]?.click());
                await vi.waitFor(() =>
                    expect(new URLSearchParams(states.at(-1)?.search).get('inventory')).toBe(
                        '{"type":"group","rules":[]}'
                    )
                );
                const previousUrl = mounted.querySelector('output')?.textContent;
                if (previousUrl === undefined || previousUrl === '') throw new Error('Expected current URL');
                port.postMessage({ type: 'menu', slug: '' });
                port.postMessage({ type: 'menu', slug: '../admin?filter=private' });
                port.postMessage({ type: 'menu', slug: 'a'.repeat(257) });
                port.postMessage({ type: 'menu', slug: 'approvals' });
                await vi.waitFor(() => {
                    expect(mounted.querySelector('output')?.textContent).toBe(
                        previousUrl.replace('#details', '#approvals')
                    );
                    expect(hashes.at(-1)).toBe('#approvals');
                });
                await act(async () => mounted.querySelectorAll('button')[0]?.click());
                await vi.waitFor(() => {
                    expect(mounted.querySelector('output')?.textContent).toBe(previousUrl);
                    expect(hashes.at(-1)).toBe('#details');
                });
                await act(async () => mounted.querySelectorAll('button')[1]?.click());
                await vi.waitFor(() => expect(hashes.at(-1)).toBe('#approvals'));
                expect(mounted.querySelector('iframe')).toBe(frame);
                expect(frame.srcdoc).toBe(document);
                expect(transfer).toHaveBeenCalledOnce();
            } finally {
                transfer.mockRestore();
            }
        },
        { path: '/solutions/orders/?filter=open&section=overview#details' }
    );
});

it('returns binary file replies without opening a host preview', async () => {
    // Arrange
    const script = '/* Preview bootstrap */';
    const version = 'a'.repeat(64);
    const text = '<script>window.previewExecuted = true</script><img src=x onerror="alert(1)">';
    const postMessage = vi.spyOn(workers.MessagePort.prototype, 'postMessage');
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const path = new URL(input instanceof Request ? input.url : String(input)).pathname;

        if (path === '/proxy/report') {
            return new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0xff]), {
                headers: { 'Content-Type': 'application/pdf' }
            });
        }
        if (path === '/proxy/source') return new Response(text, { headers: { 'Content-Type': 'text/html' } });
        throw new Error(`Unexpected request: ${path}`);
    });
    const reportError = vi.fn<(error: unknown) => void>();

    try {
        await withMounted(
            <ApiErrorContext value={reportError}>
                <JsxView
                    source=""
                    params={{}}
                    requestBaseUrl="/proxy/"
                    navigationBaseUrl="/"
                    runtime={{ version, modules: {} }}
                    kernel={{ script, styles: '', modules: new Map() }}
                />
            </ApiErrorContext>,
            async (mounted) => {
                await vi.waitFor(async () => {
                    await act(async () => noop());
                    expect(mounted.querySelector('iframe')).not.toBeNull();
                });
                const frame = mounted.querySelector('iframe');
                const contentWindow = frame?.contentWindow;

                if (!frame || !contentWindow) throw new Error('Expected prepared sandbox');
                const session = /__VIEW_SESSION__=(?<session>"[^"]+");/u.exec(frame.srcdoc)?.groups?.session;

                if (session === undefined) throw new Error('Expected bootstrap session');
                const transfer = vi.spyOn(contentWindow, 'postMessage').mockImplementation(noop);

                try {
                    await act(async () => {
                        window.dispatchEvent(
                            new MessageEvent('message', {
                                source: contentWindow,
                                origin: 'null',
                                data: JSON.parse(session) as unknown
                            })
                        );
                    });
                    const calls: readonly (readonly unknown[])[] = transfer.mock.calls;
                    const ports = calls[0]?.[2];

                    const port: unknown = Array.isArray(ports) ? ports[0] : null;
                    if (!(port instanceof workers.MessagePort)) {
                        throw new Error('Expected isolated preview transport');
                    }

                    // Act
                    const pdfReply = Promise.withResolvers<unknown>();
                    port.once('message', pdfReply.resolve);

                    await act(async () => {
                        port.postMessage({ id: 0, type: 'request', path: 'report', method: 'GET', binary: true });
                        await pdfReply.promise;
                    });
                    // Assert
                    const pdf: unknown = postMessage.mock.lastCall?.[0];

                    if (pdf === null || typeof pdf !== 'object' || !('data' in pdf) || !(pdf.data instanceof Blob)) {
                        throw new Error('Expected PDF Blob reply');
                    }
                    expect(postMessage).toHaveBeenLastCalledWith({ id: 0, ok: true, data: pdf.data });
                    expect(pdf.data.type).toBe('application/pdf');
                    expect(new Uint8Array(await pdf.data.arrayBuffer())).toEqual(
                        new Uint8Array([0x25, 0x50, 0x44, 0x46, 0xff])
                    );
                    expect(document.querySelector('[role="dialog"]')).toBeNull();

                    const textReply = Promise.withResolvers<unknown>();
                    port.once('message', textReply.resolve);

                    await act(async () => {
                        port.postMessage({ id: 1, type: 'request', path: 'source', method: 'GET', binary: true });
                        await textReply.promise;
                    });
                    const source: unknown = postMessage.mock.lastCall?.[0];

                    if (
                        source === null ||
                        typeof source !== 'object' ||
                        !('data' in source) ||
                        !(source.data instanceof Blob)
                    ) {
                        throw new Error('Expected HTML Blob reply');
                    }
                    expect(postMessage).toHaveBeenLastCalledWith({ id: 1, ok: true, data: source.data });
                    expect(source.data.type).toBe('text/html');
                    expect(await source.data.text()).toBe(text);
                    expect(document.querySelector('[role="dialog"]')).toBeNull();
                    expect(reportError).not.toHaveBeenCalled();
                } finally {
                    transfer.mockRestore();
                }
            }
        );
    } finally {
        fetch.mockRestore();
        postMessage.mockRestore();
    }
});
