/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { SyncDescriptor } from '@/vs/platform/instantiation/common/descriptors.js';
import { ServiceIdentifier } from '@/vs/platform/instantiation/common/instantiation.js';

export class ServiceCollection {
    private _entries = new Map<ServiceIdentifier<unknown>, unknown>();

    constructor(...entries: [ServiceIdentifier<unknown>, unknown][]) {
        for (const [id, service] of entries) {
            this.set(id, service);
        }
    }

    set<T>(id: ServiceIdentifier<T>, instanceOrDescriptor: T | SyncDescriptor<T>): T | SyncDescriptor<T> {
        const result = this.get(id);
        this._entries.set(id, instanceOrDescriptor);
        return result;
    }

    has(id: ServiceIdentifier<unknown>): boolean {
        return this._entries.has(id);
    }

    get<T>(id: ServiceIdentifier<T>): T | SyncDescriptor<T>;
    get(id: ServiceIdentifier<unknown>): unknown {
        return this._entries.get(id);
    }

    /**
     * A collection of the same services. An instantiation service adds itself
     * to the collection it is created with, so that instantiation services
     * created from the same services each need a collection of their own.
     */
    clone(): ServiceCollection {
        return new ServiceCollection(...this._entries);
    }
}
