/* SPDX-License-Identifier: MIT */

import assert from 'assert';

export function requestUrl(input: RequestInfo | URL): string {
    return input instanceof Request ? input.url : input.toString();
}

export function jsonBody(body: RequestInit['body']): unknown {
    assert(typeof body === 'string');
    return JSON.parse(body);
}
