/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { SyncDescriptor } from '@/vs/platform/instantiation/common/descriptors.js';
import { BrandedService, ServiceIdentifier } from '@/vs/platform/instantiation/common/instantiation.js';

const _registry: [ServiceIdentifier<unknown>, SyncDescriptor<unknown>][] = [];

export const enum InstantiationType {
    /**
     * Instantiate this service as soon as a consumer depends on it. _Note_ that this
     * is more costly as some upfront work is done that is likely not needed
     */
    Eager = 0,

    /**
     * Instantiate this service as soon as a consumer uses it. This is the _better_
     * way of registering a service.
     */
    Delayed = 1
}

export function registerSingleton<T, Services extends BrandedService[]>(
    id: ServiceIdentifier<T>,
    ctor: new (...services: Services) => T,
    supportsDelayedInstantiation: InstantiationType
): void;
export function registerSingleton<T>(id: ServiceIdentifier<T>, descriptor: SyncDescriptor<unknown>): void;
export function registerSingleton<T, Services extends BrandedService[]>(
    id: ServiceIdentifier<T>,
    ctorOrDescriptor: { new (...services: Services): T } | SyncDescriptor<unknown>,
    supportsDelayedInstantiation?: boolean | InstantiationType
): void {
    if (!(ctorOrDescriptor instanceof SyncDescriptor)) {
        ctorOrDescriptor = new SyncDescriptor(ctorOrDescriptor, [], Boolean(supportsDelayedInstantiation));
    }

    _registry.push([id, ctorOrDescriptor]);
}

export function getSingletonServiceDescriptors(): [ServiceIdentifier<unknown>, SyncDescriptor<unknown>][] {
    return _registry;
}
