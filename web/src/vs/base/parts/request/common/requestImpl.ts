/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { bufferToStream, VSBuffer } from '@/vs/base/common/buffer.js';
import { CancellationToken } from '@/vs/base/common/cancellation.js';
import { canceled } from '@/vs/base/common/errors.js';
import { clearMarks, mark } from '@/vs/base/common/performance.js';
import { StopWatch } from '@/vs/base/common/stopwatch.js';
import { IHeaders, IRequestContext, IRequestOptions, OfflineError } from '@/vs/base/parts/request/common/request.js';

export async function request(
    options: IRequestOptions,
    token: CancellationToken,
    isOnline?: () => boolean,
    fetcher: typeof fetch = fetch
): Promise<IRequestContext> {
    if (token.isCancellationRequested) {
        throw canceled();
    }

    const cancellation = new AbortController();
    const disposable = token.onCancellationRequested(() => cancellation.abort());
    const signal = options.timeout
        ? AbortSignal.any([cancellation.signal, AbortSignal.timeout(options.timeout)])
        : cancellation.signal;
    const watch = options.diagnosticId ? StopWatch.create(false) : undefined;
    const marks: string[] = [];
    let phase = 'headers';
    const trace = (event: string) => {
        if (options.diagnosticId) {
            const name = `code/request/${options.diagnosticId}/${event}`;
            marks.push(name);
            mark(name);
        }
    };

    try {
        const fetchInit: RequestInit = {
            method: options.type || 'GET',
            headers: getRequestHeaders(options),
            body: options.data,
            signal
        };
        if (options.disableCache) {
            fetchInit.cache = 'no-store';
        }
        if (options.followRedirects === 0) {
            fetchInit.redirect = 'manual';
        }
        trace('start');
        const res = await fetcher(options.url || '', fetchInit);
        const responseHeadersMs = watch?.elapsed();
        trace('headersReceived');
        phase = 'body';
        const body = new Uint8Array(await res.arrayBuffer());
        const responseBodyMs =
            watch && responseHeadersMs !== undefined ? watch.elapsed() - responseHeadersMs : undefined;
        trace('bodyReceived');
        return {
            res: { statusCode: res.status, headers: getResponseHeaders(res) },
            stream: bufferToStream(VSBuffer.wrap(body)),
            ...(responseHeadersMs !== undefined && responseBodyMs !== undefined
                ? { timings: { responseHeadersMs, responseBodyMs, decodedBodyBytes: body.byteLength } }
                : {})
        };
    } catch (err: unknown) {
        // Chromium body reads throw AbortError even when the signal was aborted by a timeout.
        const name = err && typeof err === 'object' && 'name' in err ? err.name : undefined;
        const reason: unknown = signal.reason;
        const timedOut =
            name === 'TimeoutError' ||
            (name === 'AbortError' &&
                reason !== null &&
                typeof reason === 'object' &&
                'name' in reason &&
                reason.name === 'TimeoutError');
        trace(
            `${phase}/${!timedOut && (token.isCancellationRequested || name === 'AbortError') ? 'cancelled' : 'failed'}`
        );
        if (isOnline && !isOnline()) {
            throw new OfflineError();
        }
        if (timedOut) {
            throw new Error(`Fetch timeout: ${options.timeout}ms`, { cause: err });
        }
        if (name === 'AbortError') {
            throw canceled();
        }
        throw err;
    } finally {
        disposable.dispose();
        for (const name of marks) {
            clearMarks(name);
        }
    }
}

function getRequestHeaders(options: IRequestOptions) {
    if (options.headers || options.user || options.password || options.proxyAuthorization) {
        const headers = new Headers();
        outer: for (const k in options.headers) {
            switch (k.toLowerCase()) {
                case 'user-agent':
                case 'accept-encoding':
                case 'content-length':
                    // unsafe headers
                    continue outer;
            }
            const header = options.headers[k];
            if (typeof header === 'string') {
                headers.set(k, header);
            } else if (Array.isArray(header)) {
                for (const h of header) {
                    headers.append(k, h);
                }
            }
        }
        if (options.user || options.password) {
            headers.set('Authorization', 'Basic ' + btoa(`${options.user || ''}:${options.password || ''}`));
        }
        if (options.proxyAuthorization) {
            headers.set('Proxy-Authorization', options.proxyAuthorization);
        }
        return headers;
    }
    return undefined;
}

function getResponseHeaders(res: Response): IHeaders {
    const headers = Object.create(null) as IHeaders;
    res.headers.forEach((value, key) => {
        if (headers[key]) {
            if (Array.isArray(headers[key])) {
                headers[key].push(value);
            } else {
                headers[key] = [headers[key], value];
            }
        } else {
            headers[key] = value;
        }
    });
    return headers;
}
