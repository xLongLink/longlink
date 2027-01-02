/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { isHotReloadEnabled } from '@/base/common/hotReload.js';
import { IDisposable } from '@/base/common/lifecycle.js';
import { autorun, IObservable } from '@/base/common/observable.js';

import { SyncDescriptor } from '@/platform/instantiation/common/descriptors.js';
import { BrandedService, IInstantiationService } from '@/platform/instantiation/common/instantiation.js';

type Contribution<Args extends unknown[]> = new (...args: Args) => IDisposable;

type Source<Args extends unknown[]> = Pick<IObservable<Contribution<Args>>, 'get' | 'read'>;

class ReloadableContribution implements IDisposable {
    private readonly autorun: IDisposable;
    instance!: IDisposable;

    constructor(clazz: Source<never>, service: IInstantiationService, ...args: unknown[]) {
        this.autorun = autorun((reader) => {
            const store = reader.store;
            const descriptor = new SyncDescriptor(clazz.read(reader), args);
            this.instance = store.add(service.createInstance(descriptor));
        });
    }

    dispose(): void {
        this.autorun.dispose();
    }
}

export function hotClassGetOriginalInstance<T>(value: T): T;
export function hotClassGetOriginalInstance(value: unknown): unknown {
    return value instanceof ReloadableContribution ? value.instance : value;
}

export function wrapInHotClass0<Args extends BrandedService[]>(clazz: Source<Args>): Contribution<Args>;
export function wrapInHotClass0(clazz: Source<never>): Contribution<never> {
    if (!isHotReloadEnabled()) return clazz.get();
    class Wrapper extends ReloadableContribution {
        constructor(@IInstantiationService service: IInstantiationService) {
            super(clazz, service);
        }
    }
    return Wrapper;
}

export function wrapInHotClass1<Args extends [unknown, ...BrandedService[]]>(clazz: Source<Args>): Contribution<Args>;
export function wrapInHotClass1(clazz: Source<never>): Contribution<never> {
    if (!isHotReloadEnabled()) return clazz.get();
    class Wrapper extends ReloadableContribution {
        constructor(arg: unknown, @IInstantiationService service: IInstantiationService) {
            super(clazz, service, arg);
        }
    }
    return Wrapper;
}
