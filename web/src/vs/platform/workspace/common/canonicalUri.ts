/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@/vs/base/common/cancellation.js';
import { Event } from '@/vs/base/common/event.js';
import { IDisposable } from '@/vs/base/common/lifecycle.js';
import { URI, UriComponents } from '@/vs/base/common/uri.js';

import { createDecorator } from '@/vs/platform/instantiation/common/instantiation.js';

export interface ICanonicalUriProvider {
    readonly scheme: string;
    provideCanonicalUri(uri: UriComponents, targetScheme: string, token: CancellationToken): Promise<URI | undefined>;
}

export const ICanonicalUriService = createDecorator<ICanonicalUriService>('canonicalUriIdentityService');

export interface ICanonicalUriService {
    readonly _serviceBrand: undefined;
    readonly onDidRegisterCanonicalUriProvider: Event<string>;

    registerCanonicalUriProvider(provider: ICanonicalUriProvider): IDisposable;
    provideCanonicalUri(uri: URI, targetScheme: string, token: CancellationToken): Promise<URI | undefined>;
}
