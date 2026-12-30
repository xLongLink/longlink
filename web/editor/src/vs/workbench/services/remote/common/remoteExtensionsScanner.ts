/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as platform from '@vswork/core/common/platform.js';
import { Mutable } from '@vswork/core/common/types.js';
import { URI } from '@vswork/core/common/uri.js';
import { IChannel } from '@vswork/core/parts/ipc/common/ipc.js';
import { IExtensionDescription } from '@vswork/platform/extensions/common/extensions.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import {
    IRemoteExtensionsScannerService,
    RemoteExtensionsScannerChannelName
} from '@vswork/platform/remote/common/remoteExtensionsScanner.js';

import { IRemoteAgentService } from './remoteAgentService.js';

class RemoteExtensionsScannerService implements IRemoteExtensionsScannerService {
    declare readonly _serviceBrand: undefined;

    constructor(
        @IRemoteAgentService
        private readonly remoteAgentService: IRemoteAgentService,
        @ILogService private readonly logService: ILogService
    ) {}

    async scanExtensions(): Promise<IExtensionDescription[]> {
        try {
            return await this.withChannel(async (channel) => {
                const scannedExtensions = await channel.call<Mutable<IExtensionDescription>[]>('scanExtensions', [
                    platform.language
                ]);
                scannedExtensions.forEach((extension) => {
                    extension.extensionLocation = URI.revive(extension.extensionLocation);
                });
                return scannedExtensions;
            }, []);
        } catch (error) {
            this.logService.error(error as Error);
            return [];
        }
    }

    private withChannel<R>(callback: (channel: IChannel) => Promise<R>, fallback: R): Promise<R> {
        const connection = this.remoteAgentService.getConnection();
        if (!connection) {
            return Promise.resolve(fallback);
        }
        return connection.withChannel(RemoteExtensionsScannerChannelName, (channel) => callback(channel));
    }
}

registerSingleton(IRemoteExtensionsScannerService, RemoteExtensionsScannerService, InstantiationType.Delayed);
