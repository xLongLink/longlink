/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IInstantiationService } from '@/platform/instantiation/common/instantiation.js';

import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '@/workbench/common/contributions.js';
import { TokenClassificationExtensionPoints } from '@/workbench/services/themes/common/tokenClassificationExtensionPoint.js';
import { JSONValidationExtensionPoint } from '@/workbench/api/common/jsonValidationExtensionPoint.js';
import { StatusBarItemsExtensionPoint } from '@/workbench/api/browser/statusBarExtensionPoint.js';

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
