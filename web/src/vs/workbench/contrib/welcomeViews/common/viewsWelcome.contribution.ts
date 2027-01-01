/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { ExtensionsRegistry } from '@/vs/workbench/services/extensions/common/extensionsRegistry.js';
import { ViewsWelcomeContribution } from '@/vs/workbench/contrib/welcomeViews/common/viewsWelcomeContribution.js';
import { ViewsWelcomeExtensionPoint, viewsWelcomeExtensionPointDescriptor } from '@/vs/workbench/contrib/welcomeViews/common/viewsWelcomeExtensionPoint.js';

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
