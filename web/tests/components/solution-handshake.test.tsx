// @vitest-environment happy-dom
import type { MessagePort } from 'node:worker_threads';

import { act } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { waitForRender } from '../render';
import {
    cleanupPage,
    connectView,
    manifestResponse,
    observeView,
    renderPage,
    sourceResponse,
    stubFetch,
    unmountPage,
    waitForView
} from './solution-fixture';

afterEach(cleanupPage);

function issueRequests() {
    const fetchView = vi.fn((url: string) => {
        if (url.endsWith('/views.json'))
            return manifestResponse([
                { path: 'issues.jsx', route: '/issues' },
                { path: 'views/issues/[item]', route: '/issues/:issueId' }
            ]);

        return sourceResponse('export default function Issue({ params }) { return <Text>{params.issueId}</Text>; }');
    });
    stubFetch(fetchView);
    return fetchView;
}

async function expectActiveFrame(output: HTMLElement) {
    // A successful handshake cancels the startup deadline without removing the frame.
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(output.querySelector('iframe')).not.toBeNull();
}

it('transfers dynamic route parameters', async () => {
    // Arrange
    vi.useFakeTimers();
    const fetchView = issueRequests();
    // Act
    const output = await renderPage('/issues/42');

    // Assert
    const { frame, session, transfer } = await observeView(output);
    expect(fetchView.mock.calls.map(([url]) => decodeURI(new URL(url).pathname))).toEqual([
        '/views.json',
        '/views/issues/[item]'
    ]);

    // Authenticated window dispatch transfers the route parameters synchronously.
    window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, origin: 'null', data: session }));
    expect(transfer).toHaveBeenCalledOnce();
    expect(transfer.mock.calls[0]?.[0]).toHaveProperty('params', { issueId: '42' });
    expect(document.title).toBe('Item | LongLink');

    await expectActiveFrame(output);
});

async function homeHandshake() {
    const source = 'export default function Home() { return <Text>Home</Text>; }';
    stubFetch((url) =>
        url.endsWith('/views.json') ? manifestResponse([{ path: 'home.jsx', route: '/home' }]) : sourceResponse(source)
    );
    const output = await renderPage('/home');
    const { frame, session, transfer } = await observeView(output);
    const handshake = { source: frame.contentWindow, origin: 'null', data: session };
    return { source, output, frame, session, transfer, handshake };
}

it.each([
    { name: 'source window', overrides: { source: window } },
    { name: 'origin', overrides: { origin: 'https://attacker.example' } },
    { name: 'session', overrides: { data: 'wrong-session' } }
])('rejects a handshake with the wrong $name without consuming a valid handshake', async ({ overrides }) => {
    // Arrange
    vi.useFakeTimers();
    const { source, output, frame, session, transfer, handshake } = await homeHandshake();
    // Act
    window.dispatchEvent(new MessageEvent('message', { ...handshake, ...overrides }));

    // Assert
    // Window dispatch is synchronous, so rejection must not transfer a capability.
    expect(transfer).not.toHaveBeenCalled();

    // A correctly authenticated bootstrap must still acquire its port and cancel the deadline.
    window.dispatchEvent(new MessageEvent('message', handshake));
    expect(transfer).toHaveBeenCalledOnce();
    expect(transfer.mock.calls[0]?.[0]).toEqual({
        session,
        source,
        params: {},
        hash: '',
        navigationBaseUrl: 'http://localhost:3000/',
        appearance: { theme: 'system' }
    });
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(output.querySelector('iframe')).toBe(frame);
});

it.each([{ type: 'failed' }, { id: -1, path: 'entry.js' }])(
    'revokes startup capabilities after an asset failure message: %j',
    async (message) => {
        // Arrange
        stubFetch((url) =>
            url.endsWith('/views.json')
                ? manifestResponse([{ path: 'home.jsx', route: '/home' }])
                : sourceResponse('export default () => null;')
        );
        const output = await renderPage('/home');
        const port = await connectView(output, 1);
        const closed = vi.fn<() => void>();
        port.on('close', closed);

        try {
            // Act
            port.postMessage(message);

            // Assert
            await waitForRender(() => {
                expect(output.textContent).toContain('Unable to load this View');
                expect(output.querySelector('iframe')).toBeNull();
                expect(closed).toHaveBeenCalled();
            });
        } finally {
            port.close();
        }
    }
);

function trackRequests() {
    const requests: string[] = [];
    stubFetch((url) => {
        if (url.endsWith('/views.json')) return manifestResponse([{ path: 'home.jsx', route: '/home' }]);

        if (url.endsWith('/home.jsx')) return sourceResponse('export default function Home() { return null; }');
        requests.push(new URL(url).pathname);

        return Response.json({ value: 'accepted' });
    });
    return requests;
}

async function homePort() {
    const port = await connectView(await renderPage('/home'));
    const replies: unknown[] = [];
    port.on('message', (message: unknown) => {
        replies.push(message);
    });
    return { port, replies };
}

it('rejects forbidden request options while keeping the capability channel usable', async () => {
    // Arrange
    const requests = trackRequests();
    const { port, replies } = await homePort();
    try {
        // Act
        port.postMessage({ type: 'request', id: 1, path: 'items', method: 'GET', credentials: 'include' });
        port.postMessage({ type: 'request', id: 2, path: 'items', method: 'GET' });

        // Assert
        // The valid reply is a same-port barrier after the rejected command.
        await vi.waitFor(() => expect(replies).toEqual([{ id: 2, ok: true, data: { value: 'accepted' } }]));
        expect(requests).toEqual(['/items']);
    } finally {
        port.close();
    }
});

function pendingRequest() {
    const { promise: response, resolve: release } = Promise.withResolvers<Response>();

    const observed: { request?: Request } = {};
    stubFetch(async (url, incoming) => {
        if (url.endsWith('/views.json')) return manifestResponse([{ path: 'home.jsx', route: '/home' }]);

        if (url.endsWith('/home.jsx')) return sourceResponse('export default function Home() { return null; }');
        observed.request = incoming;

        return response;
    });
    return { observed, release };
}

async function drainMessages() {
    const barrier = new MessageChannel();
    try {
        // Drain the resumed transport and queued port messages without sleeping.
        const drained = Promise.withResolvers<MessageEvent>();
        barrier.port2.addEventListener('message', drained.resolve, { once: true });
        barrier.port2.start();

        barrier.port1.postMessage(null);
        await drained.promise;
    } finally {
        barrier.port1.close();
        barrier.port2.close();
    }
}

async function abortRequest(port: MessagePort, request: ReturnType<typeof pendingRequest>) {
    const { observed, release } = request;
    // Act
    port.postMessage({ type: 'request', id: 1, path: 'items', method: 'GET' });
    await vi.waitFor(() => expect(observed.request).toBeDefined());
    expect(observed.request?.signal.aborted).toBe(false);
    await unmountPage();

    // Assert
    // Observe cancellation before any teardown hook can abort the transport.
    expect(observed.request?.signal.aborted).toBe(true);
    await act(async () => release(Response.json({ value: 'late' })));
    await drainMessages();
}

it('aborts an outstanding request and delivers no reply after unmount', async () => {
    // Arrange
    const request = pendingRequest();
    const { port, replies } = await homePort();
    try {
        await abortRequest(port, request);
        expect(replies).toEqual([]);
    } finally {
        await act(async () => request.release(Response.json(null)));
        port.close();
    }
});

function expectProxyRequests(requests: Request[]) {
    // Identify contract requests independently of runtime asset loading order and count.
    const manifestRequest = requests.find((request) => new URL(request.url).pathname === '/proxy/views.json');
    const viewRequest = requests.find((request) => new URL(request.url).pathname === '/proxy/home.jsx');

    if (!manifestRequest || !viewRequest) throw new Error('Missing manifest or JSX request');
    const manifestUrl = new URL(manifestRequest.url);
    expect(`${manifestUrl.pathname}${manifestUrl.search}${manifestUrl.hash}`).toBe(
        '/proxy/views.json?version=1#manifest'
    );
    expect(viewRequest.headers.get('accept')).toBe('text/plain');
}

it('keeps a custom manifest URL and fetches JSX beside it without executing it in the host', async () => {
    // Arrange
    const requests: Request[] = [];
    stubFetch((url, request) => {
        requests.push(request);

        if (url.endsWith('/proxy/views.json?version=1#manifest'))
            return manifestResponse([{ path: 'home.jsx', route: '/home' }]);

        if (url.endsWith('/proxy/home.jsx'))
            return sourceResponse('export default function Welcome() { return <Text>Welcome</Text>; }');

        throw new Error(`Unexpected request ${request.method} ${url}`);
    });

    // Act
    const output = await renderPage('/home', '/proxy/views.json?version=1#manifest');

    // Assert
    await waitForView(output);

    expectProxyRequests(requests);
    expect(output.querySelector('iframe')?.getAttribute('sandbox')).toBe(
        'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox'
    );
    expect(output.querySelector('iframe')?.srcdoc).toContain("form-action 'none'");
    expect(output.textContent).not.toContain('Welcome');
});
