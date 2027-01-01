/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';

import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { TokenClassificationExtensionPoints } from '@/vs/workbench/services/themes/common/tokenClassificationExtensionPoint.js';
import { JSONValidationExtensionPoint } from '@/vs/workbench/api/common/jsonValidationExtensionPoint.js';
import { StatusBarItemsExtensionPoint } from '@/vs/workbench/api/browser/statusBarExtensionPoint.js';

export class ExtensionPoints implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.extensionPoints';

    constructor(
        @IInstantiationService
        private readonly instantiationService: IInstantiationService
    ) {
        // Classes that handle extension points...
        this.instantiationService.createInstance(JSONValidationExtensionPoint);
        this.instantiationService.createInstance(TokenClassificationExtensionPoints);
        this.instantiationService.createInstance(StatusBarItemsExtensionPoint);
    }
}

registerWorkbenchContribution2(ExtensionPoints.ID, ExtensionPoints, WorkbenchPhase.BlockStartup);
