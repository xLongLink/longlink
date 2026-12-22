import type { Options } from 'ky';

import { api } from '@/lib/api';

import { REQUEST_TIMEOUT } from '../pending';

/** Loads a response without redirects within the request lifetime. */
export async function load(
    url: string,
    options: Pick<Options, 'headers' | 'method' | 'body' | 'cache' | 'searchParams'> & { signal: AbortSignal }
): Promise<Response> {
    // Bound the complete response lifetime, including a server that stalls after sending headers.
    return await api(url, {
        ...options,
        signal: AbortSignal.any([options.signal, AbortSignal.timeout(REQUEST_TIMEOUT)]),
        redirect: 'error',
        timeout: false
    });
}
