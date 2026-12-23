import { createHash } from 'node:crypto';
import { MessagePort } from 'node:worker_threads';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, expect, vi } from 'vitest';

import { ApiErrorContext, createErrorReporter } from '@/lib/errors';
import { DevelopmentProfile } from '@/solution/profile';
import { SolutionPage } from '@/views/host/solution-page';

import { mountRoot } from '../render';

let root: ReturnType<typeof mountRoot> | null = null;
let mountedClient: QueryClient | null = null;

export function pageClient() {
    if (!mountedClient) throw new Error('Page not mounted');
    return mountedClient;
}

export async function unmountPage() {
    await root?.unmount();
    root = null;
}

afterEach(async () => {
    await unmountPage();
    // Restore transport observers after the runtime has released its capabilities.
    vi.restoreAllMocks();

    // Clear cached queries before restoring their timers and globals.
    mountedClient?.clear();
    mountedClient = null;
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

/** Observes the ready frame's capability transfer without dispatching a handshake. */
export async function observeView(output: HTMLElement) {
    await vi.waitFor(() => expect(output.querySelector('iframe')?.srcdoc).toContain('Content-Security-Policy'));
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
export async function renderPage(initialPath = '/', viewsUrl = '/views.json', fallbackTitle?: string) {
    root = mountRoot();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mountedClient = client;

    await root.render(
        <ApiErrorContext value={createErrorReporter(vi.fn<(message: string) => void>())}>
            <QueryClientProvider client={client}>
                <MemoryRouter initialEntries={[initialPath]}>
                    <Routes>
                        <Route
                            element={
                                <>
                                    <Location />
                                    <SolutionPage
                                        developmentFooter={(users) => <DevelopmentProfile users={users} />}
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

    return root.output;
}

/** Exposes the memory-router location for assertions. */
function Location() {
    const location = useLocation();

    return <output data-path={`${location.pathname}${location.search}${location.hash}`} />;
}

type ResponseHandler = (url: string, request: Request) => Response | Promise<Response>;

/** Stubs fetch at the runtime's HTTP boundary. */
export function stubFetch(
    response: ResponseHandler,
    runtimeResponse: ResponseHandler = () => sourceResponse('')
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

export function stubNavigation(source: ResponseHandler, runtime?: ResponseHandler) {
    stubFetch((url, request) => {
        if (url.endsWith('/views.json'))
            return manifestResponse([
                { path: 'home.jsx', route: '/home' },
                { path: 'settings.jsx', route: '/settings' }
            ]);
        return source(url, request);
    }, runtime);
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
