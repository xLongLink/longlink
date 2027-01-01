/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as performance from '@vswork/core/common/performance.js';
import { OperatingSystem } from '@vswork/core/common/platform.js';
import { URI, UriDto } from '@vswork/core/common/uri.js';

import { IUserDataProfile } from '@/vs/platform/userDataProfile/common/userDataProfile.js';

export interface IRemoteAgentEnvironment {
    pid: number;
    connectionToken: string;
    appRoot: URI;
    execPath: string;
    tmpDir: URI;
    settingsPath: URI;
    mcpResource: URI;
    logsPath: URI;
    extensionHostLogsPath: URI;
    globalStorageHome: URI;
    workspaceStorageHome: URI;
    localHistoryHome: URI;
    userHome: URI;
    os: OperatingSystem;
    arch: string;
    marks: performance.PerformanceMark[];
    useHostProxy: boolean;
    profiles: { all: IUserDataProfile[]; home: URI };
    isUnsupportedGlibc: boolean;
    reconnectionGraceTime?: number;
}

export interface RemoteAgentConnectionContext {
    remoteAuthority: string;
    clientId: string;
}

export interface IGetEnvironmentDataArguments {
    remoteAuthority: string;
    profile?: string;
}

export interface IGetExtensionHostExitInfoArguments {
    remoteAuthority: string;
    reconnectionToken: string;
}

export interface IExtensionHostExitInfo {
    code: number;
    signal: string;
}

export type IRemoteAgentEnvironmentDTO = UriDto<IRemoteAgentEnvironment>;
