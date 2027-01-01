/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getErrorMessage } from '@/vs/base/common/errors.js';
import { Disposable, DisposableStore, IDisposable } from '@/vs/base/common/lifecycle.js';
import { Schemas } from '@/vs/base/common/network.js';
import { OperatingSystem } from '@/vs/base/common/platform.js';
import { DiskFileSystemProviderClient } from '@/vs/platform/files/common/diskFileSystemProviderClient.js';
import { IFileService } from '@/vs/platform/files/common/files.js';
import { ILogService } from '@/vs/platform/log/common/log.js';
import { REMOTE_FILE_SYSTEM_CHANNEL_NAME } from '@/vs/platform/remote/common/remote.js';
import { IRemoteAgentEnvironment } from '@/vs/platform/remote/common/remoteAgentEnvironment.js';

import { IRemoteAgentConnection, IRemoteAgentService } from '@/vs/workbench/services/remote/common/remoteAgentService.js';

export { REMOTE_FILE_SYSTEM_CHANNEL_NAME };

export class RemoteFileSystemProviderClient extends DiskFileSystemProviderClient {
    static register(
        remoteAgentService: IRemoteAgentService,
        fileService: IFileService,
        logService: ILogService
    ): IDisposable {
        const connection = remoteAgentService.getConnection();
        if (!connection) {
            return Disposable.None;
        }

        const disposables = new DisposableStore();

        const environmentPromise = (async () => {
            try {
                const environment = await remoteAgentService.getRawEnvironment();
                if (environment) {
                    // Register remote fsp even before it is asked to activate
                    // because, some features (configuration) wait for its
                    // registration before making fs calls.
                    fileService.registerProvider(
                        Schemas.vscodeRemote,
                        disposables.add(new RemoteFileSystemProviderClient(environment, connection))
                    );
                } else {
                    logService.error('Cannot register remote filesystem provider. Remote environment doesnot exist.');
                }
            } catch (error) {
                logService.error(
                    'Cannot register remote filesystem provider. Error while fetching remote environment.',
                    getErrorMessage(error)
                );
            }
        })();

        disposables.add(
            fileService.onWillActivateFileSystemProvider((e) => {
                if (e.scheme === Schemas.vscodeRemote) {
                    e.join(environmentPromise);
                }
            })
        );

        return disposables;
    }

    private constructor(remoteAgentEnvironment: IRemoteAgentEnvironment, connection: IRemoteAgentConnection) {
        super(connection.getChannel(REMOTE_FILE_SYSTEM_CHANNEL_NAME), {
            pathCaseSensitive: remoteAgentEnvironment.os === OperatingSystem.Linux
        });
    }
}
