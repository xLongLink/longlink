/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@/vs/base/common/event.js';
import { IChannel, IServerChannel } from '@/vs/base/parts/ipc/common/ipc.js';
import { IDiagnosticInfo, IDiagnosticInfoOptions } from '@/vs/platform/diagnostics/common/diagnostics.js';
import { createDecorator } from '@/vs/platform/instantiation/common/instantiation.js';
import {
    IExtensionHostExitInfo,
    IRemoteAgentEnvironment,
    RemoteAgentConnectionContext
} from '@/vs/platform/remote/common/remoteAgentEnvironment.js';

export const IRemoteAgentService = createDecorator<IRemoteAgentService>('remoteAgentService');

export const nullRemoteAgentService: IRemoteAgentService = {
    _serviceBrand: undefined,
    getConnection: () => null,
    getEnvironment: () => Promise.resolve(null),
    getDiagnosticInfo: () => Promise.resolve(undefined)
};

export interface IRemoteAgentService {
    readonly _serviceBrand: undefined;

    getConnection(): IRemoteAgentConnection | null;
    /**
     * Get the remote environment. In case of an error, returns `null`.
     */
    getEnvironment(): Promise<IRemoteAgentEnvironment | null>;

    getDiagnosticInfo(options: IDiagnosticInfoOptions): Promise<IDiagnosticInfo | undefined>;
}

export type { IExtensionHostExitInfo };

export interface IRemoteAgentConnection {
    readonly remoteAuthority: string;
    /** False before connection establishment, during reconnection, and after disconnection. */
    readonly isConnected: boolean;

    readonly onReconnecting: Event<void>;

    end(): Promise<void>;
    dispose(): void;
    getChannel<T extends IChannel>(channelName: string): T;
    withChannel<T extends IChannel, R>(channelName: string, callback: (channel: T) => Promise<R>): Promise<R>;
    registerChannel<T extends IServerChannel<RemoteAgentConnectionContext>>(channelName: string, channel: T): void;
    getInitialConnectionTimeMs(): Promise<number>;
    updateGraceTime(graceTime: number): void;
}
