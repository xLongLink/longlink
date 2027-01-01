/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '@/vs/base/common/event.js';
import { Disposable } from '@/vs/base/common/lifecycle.js';
import { IConstructorSignature, IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';
import type { Composite } from '@/ui/workbench/composite.js';

/**
 * A composite descriptor is a lightweight descriptor of a composite in the workbench.
 */
export abstract class CompositeDescriptor<T extends Composite> {
    constructor(
        private readonly ctor: IConstructorSignature<T>,
        readonly id: string,
        readonly name: string,
        readonly cssClass?: string,
        readonly order?: number,
        readonly requestedIndex?: number
    ) {}

    instantiate(instantiationService: IInstantiationService): T {
        return instantiationService.createInstance(this.ctor);
    }
}

export abstract class CompositeRegistry<T extends Composite> extends Disposable {
    private readonly _onDidRegister = this._register(new Emitter<CompositeDescriptor<T>>());
    readonly onDidRegister = this._onDidRegister.event;

    private readonly _onDidDeregister = this._register(new Emitter<CompositeDescriptor<T>>());
    readonly onDidDeregister = this._onDidDeregister.event;

    private readonly composites: CompositeDescriptor<T>[] = [];

    protected registerComposite(descriptor: CompositeDescriptor<T>): void {
        if (this.compositeById(descriptor.id)) {
            return;
        }

        this.composites.push(descriptor);
        this._onDidRegister.fire(descriptor);
    }

    protected deregisterComposite(id: string): void {
        const descriptor = this.compositeById(id);
        if (!descriptor) {
            return;
        }

        this.composites.splice(this.composites.indexOf(descriptor), 1);
        this._onDidDeregister.fire(descriptor);
    }

    getComposite(id: string): CompositeDescriptor<T> | undefined {
        return this.compositeById(id);
    }

    protected getComposites(): CompositeDescriptor<T>[] {
        return this.composites.slice(0);
    }

    private compositeById(id: string): CompositeDescriptor<T> | undefined {
        return this.composites.find((composite) => composite.id === id);
    }
}
