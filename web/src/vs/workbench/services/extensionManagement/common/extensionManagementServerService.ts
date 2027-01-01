/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '@/vs/nls.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';

import {
    ExtensionInstallLocation,
    IExtensionManagementServer,
    IExtensionManagementServerService,
    IProfileAwareExtensionManagementService
} from '@/vs/workbench/services/extensionManagement/common/extensionManagement.js';

export class ExtensionManagementServerService implements IExtensionManagementServerService {
    declare readonly _serviceBrand: undefined;

    readonly localExtensionManagementServer: IExtensionManagementServer | null = null;
    readonly remoteExtensionManagementServer: IExtensionManagementServer | null = null;
    readonly webExtensionManagementServer: IExtensionManagementServer;

    constructor(
        @IProfileAwareExtensionManagementService extensionManagementService: IProfileAwareExtensionManagementService
    ) {
        this.webExtensionManagementServer = {
            id: 'web',
            extensionManagementService,
            label: localize('browser', 'Browser')
        };
    }

    getExtensionManagementServer(): IExtensionManagementServer {
        return this.webExtensionManagementServer;
    }

    getExtensionInstallLocation(): ExtensionInstallLocation {
        return ExtensionInstallLocation.Web;
    }
}

registerSingleton(IExtensionManagementServerService, ExtensionManagementServerService, InstantiationType.Delayed);
