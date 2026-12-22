import { createHash } from 'node:crypto';
import { MessagePort } from 'node:worker_threads';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { noop } from 'es-toolkit';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, expect, vi } from 'vitest';

import { ApiErrorContext, createErrorReporter } from '@/lib/errors';
import { DevelopmentProfile } from '@/solution/profile';
import { SolutionPage } from '@/views/host/solution-page';

let root: ReturnType<typeof createRoot> | null = null;
let mountedClient: QueryClient | null = null;
let mountedContainer: HTMLDivElement | null = null;

export function pageClient() {
    if (!mountedClient) throw new Error('Page not mounted');
    return mountedClient;
}

export async function unmountPage() {
    // Unmount before removing the container and restoring globals.
    const mountedRoot = root;

    if (mountedRoot) await act(async () => mountedRoot.unmount());

    root = null;
}

afterEach(async () => {
    await unmountPage();
    // Restore transport observers after the runtime has released its capabilities.
    vi.restoreAllMocks();

    // Clear cached queries before restoring their timers and globals.
    mountedClient?.clear();
    mountedClient = null;
    mountedContainer?.remove();
    mountedContainer = null;
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

/** Observes the ready frame's capability transfer without dispatching a handshake. */
export async function observeView(output: HTMLElement) {
    await vi.waitFor(async () => {
        await act(async () => noop());
        expect(output.querySelector('iframe')?.srcdoc).toContain('Content-Security-Policy');
    });
    const frame = output.querySelector('iframe');

    if (!frame?.contentWindow) throw new Error('Missing isolated frame');
    const session = /__VIEW_SESSION__="(?<session>[^"]+)"/u.exec(frame.srcdoc)?.groups?.session;

    if (session === undefined) throw new Error('Missing bootstrap session');
    const transfer = vi.spyOn(frame.contentWindow, 'postMessage');

    return { frame, session, transfer };
}

/** Acquires the actual capability port through the authenticated bootstrap handshake. */
export async function connectView(output: HTMLElement, portIndex: 0 | 1 = 0): Promise<MessagePort> {
    const { frame, session, transfer } = await observeView(output);
    window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, origin: 'null', data: session }));
    // Inspect the transfer-list overload using Node's actual port, not the DOM constructor.
    const args: readonly unknown[] = transfer.mock.calls[0] ?? [];
    const ports = args.at(2);

    if (!Array.isArray(ports) || !(ports[portIndex] instanceof MessagePort))
        throw new Error('Missing transferred capability port');

    expect(args[0]).toMatchObject({ appearance: { theme: 'system' } });

    return ports[portIndex];
}

/** Mounts the real page with isolated queries and routing. */
export async function renderPage(
    initialPath = '/',
    viewsUrl = '/views.json',
    fallbackTitle?: string
): Promise<HTMLDivElement> {
    const container = document.createElement('div');
    mountedContainer = container;
    document.body.append(container);
    const mountedRoot = createRoot(container);
    root = mountedRoot;
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mountedClient = client;

    await act(async () => {
        mountedRoot.render(
            <ApiErrorContext value={createErrorReporter(vi.fn<(message: string) => void>())}>
                <QueryClientProvider client={client}>
                    <MemoryRouter initialEntries={[initialPath]}>
                        <Routes>
                            <Route
                                element={
                                    <>
                                        <Location />
                                        <SolutionPage
                                            action={null}
                                            developmentAction={(users) => <DevelopmentProfile users={users} />}
                                            breadcrumb={null}
                                            fallbackTitle={fallbackTitle}
                                            viewsUrl={viewsUrl}
                                        />
                                    </>
                                }
                                path="*"
                            />
                        </Routes>
                    </MemoryRouter>
                </QueryClientProvider>
            </ApiErrorContext>
        );
    });

    return container;
}

/** Exposes the memory-router location for assertions. */
function Location() {
    const location = useLocation();

    return <output data-path={`${location.pathname}${location.search}${location.hash}`} />;
}

/** Stubs fetch at the runtime's HTTP boundary. */
export function stubFetch(
    response: (url: string, request: Request) => Response | Promise<Response>,
    runtimeResponse: (url: string, request: Request) => Response | Promise<Response> = () => sourceResponse('')
): void {
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
        // Normalize standard fetch inputs without depending on Ky's argument representation.
        const request = input instanceof Request ? input : new Request(input, init);
        const { url } = request;

        const { pathname } = new URL(url);

        if (pathname.endsWith('/views/runtime.js') || pathname.endsWith('/views/runtime.css'))
            return runtimeResponse(url, request);

        return response(url, request);
    });
}

/** Creates a catalog pinned to the empty runtime assets supplied by the transport fixture. */
export function manifestResponse(
    views: readonly { path: string; route: string; width?: 'wide' | 'compact' }[],
    tabs: readonly { route: string; label?: string }[] = views
        .filter((view) => view.route !== '/' && !view.route.includes('/', 1) && !view.route.includes('/:'))
        .map((view) => ({ route: view.route }))
): Response {
    return Response.json({
        views,
        tabs,
        runtime: { version: createHash('sha256').update('\n\n{}').digest('hex'), modules: {} }
    });
}

/** Creates a source fetch response. */
export function sourceResponse(body: string): Response {
    return new Response(body, { headers: { 'Content-Type': 'text/plain' } });
}
