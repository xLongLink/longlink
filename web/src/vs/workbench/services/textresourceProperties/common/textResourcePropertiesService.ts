/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Schemas } from '@vswork/core/common/network.js';
import { OperatingSystem, OS } from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';
import { ITextResourcePropertiesService } from '@vswork/editor/common/services/textResourceConfiguration.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IRemoteAgentEnvironment } from '@vswork/platform/remote/common/remoteAgentEnvironment.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';

import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { IRemoteAgentService } from '@/vs/workbench/services/remote/common/remoteAgentService.js';

export class TextResourcePropertiesService implements ITextResourcePropertiesService {
    declare readonly _serviceBrand: undefined;

    private remoteEnvironment: IRemoteAgentEnvironment | null = null;

    constructor(
        @IConfigurationService
        private readonly configurationService: IConfigurationService,
        @IRemoteAgentService remoteAgentService: IRemoteAgentService,
        @IWorkbenchEnvironmentService
        private readonly environmentService: IWorkbenchEnvironmentService,
        @IStorageService private readonly storageService: IStorageService
    ) {
        remoteAgentService
            .getEnvironment()
            .then((remoteEnv) => (this.remoteEnvironment = remoteEnv))
            .catch(onUnexpectedError);
    }

    getEOL(resource?: URI, language?: string): string {
        const eol = this.configurationService.getValue('files.eol', { overrideIdentifier: language, resource });
        if (eol && typeof eol === 'string' && eol !== 'auto') {
            return eol;
        }
        const os = this.getOS(resource);
        return os === OperatingSystem.Linux || os === OperatingSystem.Macintosh ? '\n' : '\r\n';
    }

    private getOS(resource?: URI): OperatingSystem {
        let os = OS;

        const remoteAuthority = this.environmentService.remoteAuthority;
        if (remoteAuthority) {
            if (resource && resource.scheme !== Schemas.file) {
                const osCacheKey = `resource.authority.os.${remoteAuthority}`;
                os = this.remoteEnvironment
                    ? this.remoteEnvironment.os
                    : /* Get it from cache */ this.storageService.getNumber(osCacheKey, StorageScope.WORKSPACE, OS);
                this.storageService.store(osCacheKey, os, StorageScope.WORKSPACE, StorageTarget.MACHINE);
            }
        }

        return os;
    }
}

registerSingleton(ITextResourcePropertiesService, TextResourcePropertiesService, InstantiationType.Delayed);
