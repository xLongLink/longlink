import { once } from 'node:events';
import { createServer, type RequestListener } from 'node:http';

import { afterEach, expect, it, vi } from 'vitest';

import { load } from '@/views/host/transport';
import { REQUEST_TIMEOUT } from '@/views/pending';

afterEach(() => {
    vi.restoreAllMocks();
});

async function listen(handler: RequestListener) {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');

    // SAFETY: TCP listen above guarantees an IP address rather than a Unix socket path.
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('Expected a TCP address');
    return {
        url: `http://127.0.0.1:${address.port}`,
        closeConnections: () => server.closeAllConnections(),
        async [Symbol.asyncDispose]() {
            server.closeAllConnections();
            await server[Symbol.asyncDispose]();
        }
    };
}

it('rejects redirects without requesting their destination', async () => {
    // Arrange
    const paths: (string | undefined)[] = [];
    await using server = await listen((incoming, response) => {
        paths.push(incoming.url);
        if (incoming.url === '/source') response.writeHead(302, { Location: '/destination' });
        else if (incoming.url !== '/destination') response.writeHead(404);
        response.end();
    });

    // Act
    const request = load(`${server.url}/source`, { signal: new AbortController().signal });

    // Assert
    await expect(request).rejects.toBeInstanceOf(Error);
    expect(paths.length).toBeGreaterThan(0);
    expect(new Set(paths)).toEqual(new Set(['/source']));
});

function stalledBody() {
    let consumeBody: Response['blob'] | null = null;
    let transportClosed = false;

    const { fetch } = globalThis;

    // Keep native fetch cancellation while observing when the response body is acquired.
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const response = await fetch(input, options);

        consumeBody = vi.spyOn(response, 'blob');

        return response;
    });
    return {
        handler: ((_request, response) => {
            response.once('close', () => {
                transportClosed = true;
            });

            response.writeHead(200, { 'Content-Type': 'text/plain' });
            response.write('started');
        }) satisfies RequestListener,
        async started() {
            await vi.waitFor(() => expect(consumeBody).toHaveBeenCalled());
        },
        async closed() {
            await vi.waitFor(() => expect(transportClosed).toBe(true));
        }
    };
}

function stalledRequest(server: Awaited<ReturnType<typeof listen>>, cancel: ReturnType<typeof cancellation>) {
    // Observe settlement without leaving an unhandled rejection on a failed assertion.
    let settled = false;
    let rejection: unknown = null;
    const completion = (async () => {
        try {
            const response = await load(`${server.url}/items`, { signal: cancel.signal });
            await response.blob();
        } catch (error) {
            rejection = error;
        } finally {
            settled = true;
        }
    })();
    return {
        async [Symbol.asyncDispose]() {
            cancel.abortAll();
            server.closeConnections();
            await completion;
        },
        async expectFailure(failure: DOMException) {
            await vi.waitFor(() => expect(settled).toBe(true));
            expect(rejection).toBe(failure);
        }
    };
}

function cancellation(source: 'caller' | 'deadline') {
    const caller = new AbortController();
    const deadline = new AbortController();

    const failure = new DOMException('Response interrupted', source === 'deadline' ? 'TimeoutError' : 'AbortError');

    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
    return {
        signal: caller.signal,
        failure,
        timeout,
        interrupt() {
            const controller = source === 'caller' ? caller : deadline;
            controller.abort(failure);
        },
        abortAll() {
            caller.abort(failure);
            deadline.abort(failure);
        }
    };
}

it.each(['caller', 'deadline'] as const)('interrupts a stalled response body on $0 cancellation', async (source) => {
    // Arrange
    const cancel = cancellation(source);
    const body = stalledBody();
    await using server = await listen(body.handler);
    await using request = stalledRequest(server, cancel);
    await body.started();

    // Act
    cancel.interrupt();

    // Assert
    await request.expectFailure(cancel.failure);
    expect(cancel.timeout).toHaveBeenCalledWith(REQUEST_TIMEOUT);
    await body.closed();
});
