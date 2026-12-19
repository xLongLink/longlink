import { Window } from 'happy-dom';
import { ApiError } from '@/lib/api';
import { createServer } from 'node:http';
import { REQUEST_TIMEOUT } from '@/views/pending';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { download, load, request, requestError } from '@/views/host';

afterEach(() => {
    // Restore the HTTP transport after each response-loading test.
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('Solution response loading', () => {
    it.each([false, true])('sends explicit multipart data with populated=%s', async (populated) => {
        // Arrange
        let form: FormData | undefined;
        let contentType: string | null = null;
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
            if (!(input instanceof Request)) throw new Error('Expected HTTP request');
            contentType = input.headers.get('Content-Type');
            form = await input.formData();
            return new Response(null, { status: 204 });
        });

        // Act
        await request(
            'https://solution.example/',
            {
                type: 'request',
                id: 0,
                path: 'items',
                method: 'POST',
                form: populated
                    ? [
                          ['tag', 'first'],
                          ['tag', 'second'],
                          ['file', new Blob(['contents'])]
                      ]
                    : []
            },
            new AbortController().signal
        );

        // Assert
        if (!form) throw new Error('Expected multipart data');
        expect(contentType).toMatch(/^multipart\/form-data; boundary=/);
        expect(form.getAll('tag')).toEqual(populated ? ['first', 'second'] : []);
        if (!populated) {
            expect([...form]).toEqual([]);
            return;
        }
        const file = form.get('file');
        if (!(file instanceof Blob)) throw new Error('Expected uploaded blob');
        expect(await file.text()).toBe('contents');
    });

    it.each([
        { media: 'IMAGE/PNG; charset=binary', expected: 'image/png' },
        { media: 'audio/ogg', expected: 'audio/ogg' },
        { media: 'video/mp4', expected: 'video/mp4' },
        { media: 'application/xml', expected: 'application/xml' },
        { media: 'image/svg+xml', expected: 'image/svg+xml' },
        { media: 'IMAGE/SVG+XML; charset=utf-8', expected: 'image/svg+xml' },
        { media: 'image/svg', expected: 'application/octet-stream' }
    ])('admits $media as $expected without changing attachment bytes', async ({ media, expected }) => {
        // Arrange
        const bytes = new Uint8Array([0x00, 0xff, 0x3c, 0x3e]);
        vi.spyOn(globalThis, 'fetch').mockImplementation(
            async () => new Response(bytes, { headers: { 'Content-Type': media } })
        );
        const controller = new AbortController();

        // Act
        const body = await request(
            'https://solution.example/',
            { type: 'request', id: 0, path: 'attachment.png', method: 'GET', binary: true },
            controller.signal
        );

        // Assert
        if (!(body instanceof Blob)) throw new Error('Expected binary response');
        expect(body.type).toBe(expected);
        expect(new Uint8Array(await body.arrayBuffer())).toEqual(bytes);
    });

    it('downloads SVG as inert attachment bytes and releases its link and URL', async () => {
        // Arrange
        const window = new Window();
        vi.stubGlobal('document', window.document);
        const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>active()</script></svg>';
        vi.spyOn(globalThis, 'fetch').mockImplementation(
            async () => new Response(svg, { headers: { 'Content-Type': 'image/svg+xml' } })
        );
        const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:download');
        const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
        const click = vi.spyOn(window.HTMLAnchorElement.prototype, 'click').mockImplementation(function (
            this: HTMLAnchorElement
        ) {
            expect(this.isConnected).toBe(true);
            expect(this.href).toBe('blob:download');
            expect(this.download).toBe('attachment.svg');
        });

        try {
            // Act
            await download(
                'https://solution.example/',
                { type: 'download', id: 0, path: 'attachment.svg', filename: 'attachment.svg' },
                new AbortController().signal
            );

            // Assert
            expect(click).toHaveBeenCalledTimes(1);
            expect(create).toHaveBeenCalledTimes(1);
            const body = create.mock.calls[0]?.[0];
            if (!(body instanceof Blob)) throw new Error('Expected download blob');
            expect(body.type).toBe('application/octet-stream');
            expect(await body.text()).toBe(svg);
            expect(window.document.querySelector('a, svg, script, iframe, object, embed')).toBeNull();
            await vi.waitFor(() => expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:download'));
        } finally {
            await window.happyDOM.close();
        }
    });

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
            (error: Error) => ({ rejected: true, error })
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

            let consumeBody: ReturnType<typeof vi.spyOn> | undefined;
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
                (error: DOMException) => {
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

describe('Solution request errors', () => {
    // Arrange
    it.each([
        {
            name: 'server diagnostics',
            cause: new ApiError('Database password: server-secret', 500, 'https://internal.example/items'),
            expected: { message: 'The server could not complete the request. Please try again.', status: 500, url: '' }
        },
        {
            name: 'network diagnostics',
            cause: new TypeError('Fetch failed at https://internal.example/items?token=transport-secret'),
            expected: { message: 'Solution request failed. Please try again.', status: 0, url: '' }
        },
        {
            name: 'invalid JSON diagnostics',
            cause: new SyntaxError('Invalid response: server-secret'),
            expected: { message: 'The Solution returned an invalid JSON response.', status: 0, url: '' }
        },
        {
            name: 'timeout diagnostics',
            cause: new DOMException('Timeout at https://internal.example/', 'TimeoutError'),
            expected: { message: 'Solution request timed out.', status: 0, url: '' }
        }
    ])('redacts $name before replying to the sandbox', ({ cause, expected }) => {
        // Act
        const failure = requestError(cause);

        // Assert
        expect(failure).toBeInstanceOf(ApiError);
        expect(failure).not.toBe(cause);
        expect(failure).toMatchObject(expected);
        expect(failure.cause).toBeUndefined();
        expect(failure.stack).not.toContain(cause.message);
    });

    it('preserves bounded client feedback without exposing transport metadata', () => {
        // Arrange
        const feedback = 'x'.repeat(1024);
        const cause = new ApiError(`${feedback}overflow`, 422, 'https://internal.example/items?token=transport-secret');

        // Act
        const failure = requestError(cause);

        // Assert
        expect(failure).toBeInstanceOf(ApiError);
        expect(failure).not.toBe(cause);
        expect(failure).toMatchObject({ message: feedback, status: 422, url: '' });
        expect(failure.cause).toBeUndefined();
        expect(failure.stack).not.toContain('overflow');
        expect(failure.stack).not.toContain(cause.url);
    });
});
