/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { revive } from '@vswork/core/common/marshalling.js';
import { URI } from '@vswork/core/common/uri.js';
import { IChannel } from '@vswork/core/parts/ipc/common/ipc.js';
import { ProtocolConstants } from '@vswork/core/parts/ipc/common/ipc.net.js';
import { IDiagnosticInfo, IDiagnosticInfoOptions } from '@vswork/platform/diagnostics/common/diagnostics.js';
import type {
    IExtensionHostExitInfo,
    IGetEnvironmentDataArguments,
    IGetExtensionHostExitInfoArguments,
    IRemoteAgentEnvironment,
    IRemoteAgentEnvironmentDTO
} from '@vswork/platform/remote/common/remoteAgentEnvironment.js';

export type { IGetEnvironmentDataArguments, IGetExtensionHostExitInfoArguments, IRemoteAgentEnvironmentDTO };

export class RemoteExtensionEnvironmentChannelClient {
    static async getEnvironmentData(
        channel: IChannel,
        remoteAuthority: string,
        profile: string | undefined
    ): Promise<IRemoteAgentEnvironment> {
        const args: IGetEnvironmentDataArguments = { remoteAuthority, profile };

        const data = await channel.call<IRemoteAgentEnvironmentDTO>('getEnvironmentData', args);
        const reconnectionGraceTime =
            typeof data.reconnectionGraceTime === 'number' && data.reconnectionGraceTime >= 0
                ? data.reconnectionGraceTime
                : ProtocolConstants.ReconnectionGraceTime;

        return {
            pid: data.pid,
            connectionToken: data.connectionToken,
            appRoot: URI.revive(data.appRoot),
            execPath: data.execPath,
            tmpDir: URI.revive(data.tmpDir),
            settingsPath: URI.revive(data.settingsPath),
            mcpResource: URI.revive(data.mcpResource),
            logsPath: URI.revive(data.logsPath),
            extensionHostLogsPath: URI.revive(data.extensionHostLogsPath),
            globalStorageHome: URI.revive(data.globalStorageHome),
            workspaceStorageHome: URI.revive(data.workspaceStorageHome),
            localHistoryHome: URI.revive(data.localHistoryHome),
            userHome: URI.revive(data.userHome),
            os: data.os,
            arch: data.arch,
            marks: data.marks,
            useHostProxy: data.useHostProxy,
            profiles: revive(data.profiles),
            isUnsupportedGlibc: data.isUnsupportedGlibc,
            reconnectionGraceTime
        };
    }

    static async getExtensionHostExitInfo(
        channel: IChannel,
        remoteAuthority: string,
        reconnectionToken: string
    ): Promise<IExtensionHostExitInfo | null> {
        const args: IGetExtensionHostExitInfoArguments = { remoteAuthority, reconnectionToken };
        return channel.call<IExtensionHostExitInfo | null>('getExtensionHostExitInfo', args);
    }

    static getDiagnosticInfo(channel: IChannel, options: IDiagnosticInfoOptions): Promise<IDiagnosticInfo> {
        return channel.call<IDiagnosticInfo>('getDiagnosticInfo', options);
    }

    static async ping(channel: IChannel): Promise<void> {
        await channel.call<void>('ping');
    }
}
