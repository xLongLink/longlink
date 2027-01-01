/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise, timeout } from '@/vs/base/common/async.js';
import { streamToBuffer, VSBuffer } from '@/vs/base/common/buffer.js';
import { CancellationToken, CancellationTokenSource } from '@/vs/base/common/cancellation.js';
import { isCancellationError } from '@/vs/base/common/errors.js';
import { getMarks } from '@/vs/base/common/performance.js';
import { request } from '@/vs/base/parts/request/common/requestImpl.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/editor/tests/core/common/utils.js';
import { runWithFakedTimers } from '@web/editor/tests/core/common/virtualScheduling/index.js';

suite('Fetch request diagnostics', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    function marks(id: string): string[] {
        return getMarks()
            .filter((mark) => mark.name.startsWith(`code/request/${id}/`))
            .map((mark) => mark.name);
    }

    test('stops forwarding cancellation once the response body has been read', async () => {
        const source = store.add(new CancellationTokenSource());
        let signal: AbortSignal | null | undefined;

        await request(
            { url: 'https://example.test', callSite: 'request.test.lifetime' },
            source.token,
            undefined,
            async (_url, init) => {
                signal = init?.signal;
                return new Response('done');
            }
        );
        source.cancel();

        assert.strictEqual(signal?.aborted, false);
    });

    for (const diagnosticId of [undefined, 'test-history']) {
        test(`measures headers and body independently only when opted in (${diagnosticId})`, () =>
            runWithFakedTimers({ useFakeTimers: true }, async () => {
                let headerMarks: string[] = [];
                let sentHeader: string | null = null;
                const bytes = VSBuffer.fromString('response \u00e9');
                const response = await request(
                    { url: 'https://example.test/private-path', callSite: 'request.test.diagnostics', diagnosticId },
                    CancellationToken.None,
                    undefined,
                    async (_url, init) => {
                        sentHeader = new Headers(init?.headers).get('diagnosticId');
                        await timeout(30);
                        return new (class extends Response {
                            override async arrayBuffer(): Promise<ArrayBuffer> {
                                headerMarks = marks('test-history');
                                await timeout(70);
                                return new Uint8Array(bytes.buffer).buffer;
                            }
                        })(null, { status: 200 });
                    }
                );
                const body = await streamToBuffer(response.stream);
                assert.deepStrictEqual(
                    {
                        timings: response.timings,
                        body: body.toString(),
                        headerMarks,
                        sentHeader,
                        remainingMarks: marks('test-history')
                    },
                    {
                        timings: diagnosticId
                            ? { responseHeadersMs: 30, responseBodyMs: 70, decodedBodyBytes: bytes.byteLength }
                            : undefined,
                        body: 'response \u00e9',
                        headerMarks: diagnosticId
                            ? ['code/request/test-history/start', 'code/request/test-history/headersReceived']
                            : [],
                        sentHeader: null,
                        remainingMarks: []
                    }
                );
            }));
    }

    for (const phase of ['headers', 'body']) {
        test(`reports a timeout, not cancellation, while awaiting ${phase}`, async () => {
            let abortReason: string | undefined;
            const result = request(
                {
                    url: 'https://example.test/private-path',
                    callSite: 'request.test.timeoutDiagnostics',
                    diagnosticId: 'timeout-test',
                    timeout: 10
                },
                CancellationToken.None,
                undefined,
                async (_url, init) => {
                    const signal = init?.signal;
                    assert.ok(signal);
                    const abort = () =>
                        new Promise<never>((_resolve, reject) => {
                            signal.addEventListener(
                                'abort',
                                () => {
                                    const reason: unknown = signal.reason;
                                    assert.ok(reason instanceof DOMException);
                                    abortReason = reason.name;
                                    reject(phase === 'headers' ? reason : new DOMException('Aborted', 'AbortError'));
                                },
                                { once: true }
                            );
                        });
                    if (phase === 'headers') {
                        return abort();
                    }
                    return new (class extends Response {
                        override arrayBuffer(): Promise<ArrayBuffer> {
                            return abort();
                        }
                    })();
                }
            );
            await assert.rejects(result, { name: 'Error', message: 'Fetch timeout: 10ms' });
            assert.deepStrictEqual(
                { abortReason, remainingMarks: marks('timeout-test') },
                { abortReason: 'TimeoutError', remainingMarks: [] }
            );
        });

        test(`preserves cancellation and clears diagnostic marks while awaiting ${phase}`, () =>
            runWithFakedTimers({ useFakeTimers: true }, async () => {
                const source = store.add(new CancellationTokenSource());
                let reachedBody = false;
                const abort = async () => {
                    await timeout(25);
                    source.cancel();
                    throw new DOMException('Aborted', 'AbortError');
                };
                const result = request(
                    {
                        url: 'https://example.test/private-path',
                        callSite: 'request.test.cancelDiagnostics',
                        diagnosticId: 'cancel-test'
                    },
                    source.token,
                    undefined,
                    async () => {
                        if (phase === 'headers') {
                            return abort();
                        }
                        return new (class extends Response {
                            override async arrayBuffer(): Promise<ArrayBuffer> {
                                reachedBody = true;
                                return abort();
                            }
                        })();
                    }
                );
                await assert.rejects(result, isCancellationError);
                assert.deepStrictEqual(
                    { reachedBody, remainingMarks: marks('cancel-test') },
                    { reachedBody: phase === 'body', remainingMarks: [] }
                );
            }));
    }

    test('preserves HTTP errors and response bytes without treating them as transport failures', async () => {
        const response = await request(
            {
                url: 'https://example.test/private-path',
                callSite: 'request.test.httpDiagnostics',
                diagnosticId: 'http-test'
            },
            CancellationToken.None,
            undefined,
            () => asPromise(() => new Response('private-body', { status: 503 }))
        );

        assert.deepStrictEqual(
            {
                status: response.res.statusCode,
                bytes: response.timings?.decodedBodyBytes,
                body: (await streamToBuffer(response.stream)).toString(),
                remainingMarks: marks('http-test')
            },
            { status: 503, bytes: 12, body: 'private-body', remainingMarks: [] }
        );
    });
});
