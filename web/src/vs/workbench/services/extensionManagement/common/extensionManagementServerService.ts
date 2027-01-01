/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Schemas } from '@/vs/base/common/network.js';
import { isWeb } from '@/vs/base/common/platform.js';
import { localize } from '@/vs/nls.js';
import { IChannel } from '@/vs/base/parts/ipc/common/ipc.js';
import { IExtension } from '@/vs/platform/extensions/common/extensions.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';
import { IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';
import { ILabelService } from '@/vs/platform/label/common/label.js';

import { IRemoteAgentService } from '@/vs/workbench/services/remote/common/remoteAgentService.js';
import {
    ExtensionInstallLocation,
    IExtensionManagementServer,
    IExtensionManagementServerService
} from '@/vs/workbench/services/extensionManagement/common/extensionManagement.js';
import { RemoteExtensionManagementService } from '@/vs/workbench/services/extensionManagement/common/remoteExtensionManagementService.js';
import { WebExtensionManagementService } from '@/vs/workbench/services/extensionManagement/common/webExtensionManagementService.js';

export class ExtensionManagementServerService implements IExtensionManagementServerService {
    declare readonly _serviceBrand: undefined;

    readonly localExtensionManagementServer: IExtensionManagementServer | null = null;
    readonly remoteExtensionManagementServer: IExtensionManagementServer | null = null;
    readonly webExtensionManagementServer: IExtensionManagementServer | null = null;

    constructor(
        @IRemoteAgentService remoteAgentService: IRemoteAgentService,
        @ILabelService labelService: ILabelService,
        @IInstantiationService instantiationService: IInstantiationService
    ) {
        const remoteAgentConnection = remoteAgentService.getConnection();
        if (remoteAgentConnection) {
            const extensionManagementService = instantiationService.createInstance(
                RemoteExtensionManagementService,
                remoteAgentConnection.getChannel<IChannel>('extensions')
            );
            this.remoteExtensionManagementServer = {
                id: 'remote',
                extensionManagementService,
                get label() {
                    return (
                        labelService.getHostLabel(Schemas.vscodeRemote, remoteAgentConnection.remoteAuthority) ||
                        localize('remote', 'Remote')
                    );
                }
            };
        }
        if (isWeb) {
            const extensionManagementService = instantiationService.createInstance(WebExtensionManagementService);
            this.webExtensionManagementServer = {
                id: 'web',
                extensionManagementService,
                label: localize('browser', 'Browser')
            };
        }
    }

    getExtensionManagementServer(extension: IExtension): IExtensionManagementServer {
        if (extension.location.scheme === Schemas.vscodeRemote) {
            return this.remoteExtensionManagementServer!;
        }
        if (this.webExtensionManagementServer) {
            return this.webExtensionManagementServer;
        }
        throw new Error(`Invalid Extension ${String(extension.location)}`);
    }

    getExtensionInstallLocation(extension: IExtension): ExtensionInstallLocation | null {
        const server = this.getExtensionManagementServer(extension);
        return server === this.remoteExtensionManagementServer
            ? ExtensionInstallLocation.Remote
            : ExtensionInstallLocation.Web;
    }
}

registerSingleton(IExtensionManagementServerService, ExtensionManagementServerService, InstantiationType.Delayed);
