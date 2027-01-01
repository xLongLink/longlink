/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '@/vs/base/common/uri.js';
import { BrandedService, IConstructorSignature } from '@/vs/platform/instantiation/common/instantiation.js';
import { Registry } from '@/vs/platform/registry/common/platform.js';
import { CompositeDescriptor, CompositeRegistry } from '@/vs/workbench/browser/compositeRegistry.js';
import type { PaneComposite } from '@/ui/workbench/panecomposite.js';

/**
 * A Pane Composite descriptor is a lightweight descriptor of a Pane Composite in the workbench.
 */
export class PaneCompositeDescriptor extends CompositeDescriptor<PaneComposite> {
    static create<Services extends BrandedService[]>(
        ctor: { new (...services: Services): PaneComposite },
        id: string,
        name: string,
        cssClass?: string,
        order?: number,
        requestedIndex?: number,
        iconUrl?: URI
    ): PaneCompositeDescriptor {
        return new PaneCompositeDescriptor(
            ctor as IConstructorSignature<PaneComposite>,
            id,
            name,
            cssClass,
            order,
            requestedIndex,
            iconUrl
        );
    }

    private constructor(
        ctor: IConstructorSignature<PaneComposite>,
        id: string,
        name: string,
        cssClass?: string,
        order?: number,
        requestedIndex?: number,
        readonly iconUrl?: URI
    ) {
        super(ctor, id, name, cssClass, order, requestedIndex);
    }
}

export const Extensions = {
    Viewlets: 'workbench.contributions.viewlets',
    Panels: 'workbench.contributions.panels',
    Auxiliary: 'workbench.contributions.auxiliary'
};

export class PaneCompositeRegistry extends CompositeRegistry<PaneComposite> {
    /**
     * Registers a viewlet to the platform.
     */
    registerPaneComposite(descriptor: PaneCompositeDescriptor): void {
        super.registerComposite(descriptor);
    }

    /**
     * Deregisters a viewlet to the platform.
     */
    deregisterPaneComposite(id: string): void {
        super.deregisterComposite(id);
    }

    /**
     * Returns the viewlet descriptor for the given id or null if none.
     */
    getPaneComposite(id: string): PaneCompositeDescriptor {
        return this.getComposite(id) as PaneCompositeDescriptor;
    }

    /**
     * Returns an array of registered viewlets known to the platform.
     */
    getPaneComposites(): PaneCompositeDescriptor[] {
        return this.getComposites();
    }
}

Registry.add(Extensions.Viewlets, new PaneCompositeRegistry());
Registry.add(Extensions.Panels, new PaneCompositeRegistry());
Registry.add(Extensions.Auxiliary, new PaneCompositeRegistry());
