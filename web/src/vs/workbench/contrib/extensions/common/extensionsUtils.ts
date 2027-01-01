/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    IExtensionIdentifier,
    IExtensionManagementService,
    ILocalExtension
} from '@vswork/platform/extensionManagement/common/extensionManagement.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';

import { IWorkbenchExtensionEnablementService } from '@/vs/workbench/services/extensionManagement/common/extensionManagement.js';

export interface IExtensionStatus {
    identifier: IExtensionIdentifier;
    local: ILocalExtension;
    globallyEnabled: boolean;
}

export async function getInstalledExtensions(accessor: ServicesAccessor): Promise<IExtensionStatus[]> {
    const extensionService = accessor.get(IExtensionManagementService);
    const extensionEnablementService = accessor.get(IWorkbenchExtensionEnablementService);
    const extensions = await extensionService.getInstalled();
    return extensions.map((extension) => {
        return {
            identifier: extension.identifier,
            local: extension,
            globallyEnabled: extensionEnablementService.isEnabled(extension)
        };
    });
}
