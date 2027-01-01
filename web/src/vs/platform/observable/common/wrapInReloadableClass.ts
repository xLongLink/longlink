/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { readHotReloadableExport } from '@vswork/core/common/hotReloadHelpers.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';

import { BrandedService } from '@/vs/platform/instantiation/common/instantiation.js';
import { wrapInHotClass0, wrapInHotClass1 } from '@/vs/platform/observable/common/wrapInHotClass.js';

type Contribution<Args extends unknown[]> = new (...args: Args) => IDisposable;

export function wrapInReloadableClass0<Args extends BrandedService[]>(
    getClass: () => Contribution<Args>
): Contribution<Args> {
    return wrapInHotClass0({ get: getClass, read: (reader) => readHotReloadableExport(getClass(), reader) });
}

export function wrapInReloadableClass1<Args extends [unknown, ...BrandedService[]]>(
    getClass: () => Contribution<Args>
): Contribution<Args> {
    return wrapInHotClass1({ get: getClass, read: (reader) => readHotReloadableExport(getClass(), reader) });
}
