/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IStringDictionary } from '@vswork/core/common/collections.js';
import { ProcessItem } from '@vswork/core/common/processes.js';
import { UriComponents } from '@vswork/core/common/uri.js';

import { createDecorator } from '@/vs/platform/instantiation/common/instantiation.js';
import { IWorkspace } from '@/vs/platform/workspace/common/workspace.js';

export const ID = 'diagnosticsService';
export const IDiagnosticsService = createDecorator<IDiagnosticsService>(ID);

export interface IDiagnosticsService {
    readonly _serviceBrand: undefined;

    getPerformanceInfo(
        mainProcessInfo: IMainProcessDiagnostics,
        remoteInfo: (IRemoteDiagnosticInfo | IRemoteDiagnosticError)[],
        options?: { skipCache?: boolean; unbounded?: boolean }
    ): Promise<PerformanceInfo>;
    getSystemInfo(
        mainProcessInfo: IMainProcessDiagnostics,
        remoteInfo: (IRemoteDiagnosticInfo | IRemoteDiagnosticError)[]
    ): Promise<SystemInfo>;
    getDiagnostics(
        mainProcessInfo: IMainProcessDiagnostics,
        remoteInfo: (IRemoteDiagnosticInfo | IRemoteDiagnosticError)[]
    ): Promise<string>;
    getWorkspaceFileExtensions(workspace: IWorkspace): Promise<{ extensions: string[] }>;
    reportWorkspaceStats(workspace: IWorkspaceInformation): Promise<void>;
}

export interface IMachineInfo {
    os: string;
    cpus?: string;
    memory: string;
    vmHint: string;
    linuxEnv?: ILinuxEnv;
}

export interface ILinuxEnv {
    desktopSession?: string;
    xdgSessionDesktop?: string;
    xdgCurrentDesktop?: string;
    xdgSessionType?: string;
}

export interface IDiagnosticInfo {
    machineInfo: IMachineInfo;
    workspaceMetadata?: IStringDictionary<WorkspaceStats>;
    processes?: ProcessItem;
}
export interface SystemInfo extends IMachineInfo {
    processArgs: string;
    gpuStatus: Record<string, string>;
    screenReader: string;
    remoteData: (IRemoteDiagnosticInfo | IRemoteDiagnosticError)[];
    load?: string;
}

export interface IRemoteDiagnosticInfo extends IDiagnosticInfo {
    hostName: string;
    latency?: { current: number; average: number };
}

export interface IRemoteDiagnosticError {
    hostName: string;
    errorMessage: string;
}

export interface IDiagnosticInfoOptions {
    includeProcesses?: boolean;
    folders?: UriComponents[];
}

export interface WorkspaceStatItem {
    name: string;
    count: number;
}

export interface WorkspaceStats {
    fileTypes: WorkspaceStatItem[];
    configFiles: WorkspaceStatItem[];
    fileCount: number;
    maxFilesReached: boolean;
    launchConfigFiles: WorkspaceStatItem[];
    totalScanTime: number;
    totalReaddirCount: number;
}

export interface PerformanceInfo {
    processInfo?: string;
    workspaceInfo?: string;
}

export interface IWorkspaceInformation extends Omit<IWorkspace, 'uri'> {
    telemetryId: string | undefined;
    rendererSessionId: string;
}

export function isRemoteDiagnosticError(x: unknown): x is IRemoteDiagnosticError {
    const candidate = x as IRemoteDiagnosticError | undefined;
    return !!candidate?.hostName && !!candidate?.errorMessage;
}

export class NullDiagnosticsService implements IDiagnosticsService {
    _serviceBrand: undefined;

    getPerformanceInfo(
        _mainProcessInfo: IMainProcessDiagnostics,
        _remoteInfo: (IRemoteDiagnosticInfo | IRemoteDiagnosticError)[],
        _options?: { skipCache?: boolean; unbounded?: boolean }
    ): Promise<PerformanceInfo> {
        return Promise.resolve({});
    }

    getSystemInfo(
        _mainProcessInfo: IMainProcessDiagnostics,
        _remoteInfo: (IRemoteDiagnosticInfo | IRemoteDiagnosticError)[]
    ): Promise<SystemInfo> {
        return Promise.resolve({
            processArgs: 'nullProcessArgs',
            gpuStatus: {},
            screenReader: 'nullScreenReader',
            remoteData: [],
            os: 'nullOs',
            memory: 'nullMemory',
            vmHint: 'nullVmHint'
        });
    }

    getDiagnostics(
        _mainProcessInfo: IMainProcessDiagnostics,
        _remoteInfo: (IRemoteDiagnosticInfo | IRemoteDiagnosticError)[]
    ): Promise<string> {
        return Promise.resolve('');
    }

    getWorkspaceFileExtensions(_workspace: IWorkspace): Promise<{ extensions: string[] }> {
        return Promise.resolve({ extensions: [] });
    }

    async reportWorkspaceStats(_workspace: IWorkspaceInformation): Promise<void> {}
}

export interface IWindowDiagnostics {
    readonly id: number;
    readonly pid: number;
    readonly title: string;
    readonly folderURIs: UriComponents[];
    readonly remoteAuthority?: string;
}

export interface IProcessDiagnostics {
    readonly pid: number;
    readonly name: string;
}

export interface IGPULogMessage {
    readonly header: string;
    readonly message: string;
}

export interface IMainProcessDiagnostics {
    readonly mainPID: number;
    readonly mainArguments: string[]; // All arguments after argv[0], the exec path
    readonly windows: IWindowDiagnostics[];
    readonly pidToNames: IProcessDiagnostics[];
    readonly screenReader: boolean;
    readonly gpuFeatureStatus: Record<string, string>;
    readonly gpuLogMessages: IGPULogMessage[];
}
