/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { URI, UriComponents } from '@/vs/base/common/monacoCore.js';
export { URI, uriToFsPath, type UriComponents } from '@/vs/base/common/monacoCore.js';

export function isUriComponents(thing: unknown): thing is UriComponents {
    if (!thing || typeof thing !== 'object') {
        return false;
    }
    return (
        typeof (<UriComponents>thing).scheme === 'string' &&
        (typeof (<UriComponents>thing).authority === 'string' ||
            typeof (<UriComponents>thing).authority === 'undefined') &&
        (typeof (<UriComponents>thing).path === 'string' || typeof (<UriComponents>thing).path === 'undefined') &&
        (typeof (<UriComponents>thing).query === 'string' || typeof (<UriComponents>thing).query === 'undefined') &&
        (typeof (<UriComponents>thing).fragment === 'string' || typeof (<UriComponents>thing).fragment === 'undefined')
    );
}

export type UriDto<T> = unknown extends T ? T : { [K in keyof T]: T[K] extends URI ? UriComponents : UriDto<T[K]> };
