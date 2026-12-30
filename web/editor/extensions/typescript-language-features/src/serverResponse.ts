/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as Proto from './tsServer/protocol/protocol';

export class Cancelled {
    public readonly type = 'cancelled';

    constructor(public readonly reason: string) {}
}

export const NoContent = { type: 'noContent' } as const;

export const NoServer = { type: 'noServer' } as const;

export type Response<T extends Proto.Response> = T | Cancelled | typeof NoContent | typeof NoServer;
