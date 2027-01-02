/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IInstantiationService } from '@/platform/instantiation/common/instantiation.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/workbench/common/contributions.js';
import { ExtensionsRegistry } from '@/workbench/services/extensions/common/extensionsRegistry.js';
import { ViewsWelcomeContribution } from '@/workbench/contrib/welcomeViews/common/viewsWelcomeContribution.js';
import { ViewsWelcomeExtensionPoint, viewsWelcomeExtensionPointDescriptor } from '@/workbench/contrib/welcomeViews/common/viewsWelcomeExtensionPoint.js';

const extensionPoint = ExtensionsRegistry.registerExtensionPoint<ViewsWelcomeExtensionPoint>(
    viewsWelcomeExtensionPointDescriptor
);

class WorkbenchConfigurationContribution {
    static readonly ID = 'workbench.contrib.viewsWelcome';

    constructor(@IInstantiationService instantiationService: IInstantiationService) {
        instantiationService.createInstance(ViewsWelcomeContribution, extensionPoint);
    }
}

registerWorkbenchContribution2(
    WorkbenchConfigurationContribution.ID,
    WorkbenchConfigurationContribution,
    WorkbenchPhase.AfterRestored
);
