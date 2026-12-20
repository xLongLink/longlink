import { createServer } from 'node:http';
import { load } from '@/views/host/transport';
import { REQUEST_TIMEOUT } from '@/views/pending';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
    vi.restoreAllMocks();
});

describe('Solution HTTP transport', () => {
    it('rejects redirects without requesting their destination', async () => {
        // Arrange
        let sourceRequests = 0;
        let destinationRequests = 0;
        const unexpectedRequests: string[] = [];
        const controller = new AbortController();

        const server = createServer((incoming, response) => {
            if (incoming.url === '/source') {
                sourceRequests += 1;
                response.writeHead(302, { Location: '/destination' });
                response.end();

                return;
            }

            if (incoming.url === '/destination') {
                destinationRequests += 1;
                response.end('Redirected content');

                return;
            }

            unexpectedRequests.push(`${incoming.method} ${incoming.url}`);
            response.writeHead(404);
            response.end();
        });

        await new Promise<void>((resolve) => {
            server.listen(0, '127.0.0.1', resolve);
        });

        // SAFETY: TCP listen above guarantees an IP address rather than a Unix socket path.
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Expected a TCP address');

        // Act
        const completion = load(`http://127.0.0.1:${address.port}/source`, { signal: controller.signal }).then(
            () => ({ rejected: false, error: undefined }),
            (error: unknown) => ({ rejected: true, error })
        );

        try {
            const result = await completion;

            // Assert
            expect(result.rejected).toBe(true);
            expect(result.error).toBeInstanceOf(Error);
            expect(sourceRequests).toBeGreaterThan(0);
            expect(destinationRequests).toBe(0);
            expect(unexpectedRequests).toEqual([]);
        } finally {
            controller.abort();
            server.closeAllConnections();
            await completion;
            await new Promise<void>((resolve, reject) => {
                server.close((error) => (error ? reject(error) : resolve()));
            });
        }
    });

    it.each(['caller', 'deadline'] as const)(
        'interrupts a stalled response body on $0 cancellation',
        async (source) => {
            // Arrange
            const caller = new AbortController();
            const deadline = new AbortController();

            const failure = new DOMException(
                'Response interrupted',
                source === 'deadline' ? 'TimeoutError' : 'AbortError'
            );

            const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);

            let consumeBody: Response['blob'] | undefined;
            let transportClosed = false;

            const fetch = globalThis.fetch;

            // Keep native fetch cancellation while observing when the response body is acquired.
            vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
                const response = await fetch(input, options);

                consumeBody = vi.spyOn(response, 'blob');

                return response;
            });

            const server = createServer((_request, response) => {
                response.once('close', () => {
                    transportClosed = true;
                });

                response.writeHead(200, { 'Content-Type': 'text/plain' });
                response.write('started');
            });

            await new Promise<void>((resolve) => {
                server.listen(0, '127.0.0.1', resolve);
            });

            // SAFETY: TCP listen above guarantees an IP address rather than a Unix socket path.
            const address = server.address();
            if (!address || typeof address === 'string') throw new Error('Expected a TCP address');

            // Observe settlement without leaving an unhandled rejection on a failed assertion.
            const pending = (async () => {
                const response = await load(`http://127.0.0.1:${address.port}/items`, { signal: caller.signal });
                return await response.blob();
            })();

            let settled = false;
            let rejection: unknown;

            const completion = pending.then(
                () => {
                    settled = true;
                },
                (error: unknown) => {
                    rejection = error;
                    settled = true;
                }
            );

            try {
                await vi.waitFor(() => expect(consumeBody).toHaveBeenCalled());

                // Act
                if (source === 'caller') caller.abort(failure);
                else deadline.abort(failure);

                // Assert
                await vi.waitFor(() => expect(settled).toBe(true));
                expect(rejection).toBe(failure);
                expect(timeout).toHaveBeenCalledWith(REQUEST_TIMEOUT);
                await vi.waitFor(() => expect(transportClosed).toBe(true));
            } finally {
                // Reap unfinished work and every server connection even when an assertion fails.
                caller.abort(failure);
                deadline.abort(failure);
                server.closeAllConnections();
                await completion;
                await new Promise<void>((resolve, reject) => {
                    server.close((error) => (error ? reject(error) : resolve()));
                });
            }
        }
    );
});
