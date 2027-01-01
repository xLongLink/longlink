/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Schemas } from '@vswork/core/common/network.js';
import * as path from '@vswork/core/common/path.js';
import { isWindows, OperatingSystem } from '@vswork/core/common/platform.js';
import { isNumber, isString } from '@vswork/core/common/types.js';
import { URI, uriToFsPath } from '@vswork/core/common/uri.js';
import type { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { getRemoteName } from '@vswork/platform/remote/common/remoteHosts.js';
import {
    ITerminalBackend,
    ShellIntegrationTimeoutOverride,
    TerminalSettingId,
    TerminalShellType,
    WindowsShellType
} from '@vswork/platform/terminal/common/terminal.js';
import { escapeNonWindowsPath } from '@vswork/platform/terminal/common/terminalEnvironment.js';
import { IWorkspaceContextService, IWorkspaceFolder } from '@vswork/platform/workspace/common/workspace.js';

import { IHistoryService } from '@/vs/workbench/services/history/common/history.js';

export * from '@vswork/platform/terminal/common/terminalProcessEnvironment.js';

/**
 * Formats and escapes a path for the target shell, translating Windows drive paths for WSL when needed.
 *
 * @param resource The path or resource to be escaped and formatted.
 * @param executable The executable off the shellLaunchConfig.
 * @param title The terminal's title.
 * @param shellType The type of shell the path is being sent to.
 * @param backend The backend for the terminal.
 * @param isWindowsFrontend Whether the frontend is Windows, this is only exposed for injection via
 * tests.
 * @returns An escaped version of the path to be executed in the terminal.
 */
export async function preparePathForShell(
    resource: string | URI,
    executable: string | undefined,
    title: string,
    shellType: TerminalShellType | undefined,
    backend: Pick<ITerminalBackend, 'getWslPath' | 'remoteAuthority'> | undefined,
    os: OperatingSystem | undefined,
    isWindowsFrontend: boolean = isWindows
): Promise<string> {
    let originalPath: string;
    if (isString(resource)) {
        originalPath = resource;
    } else {
        originalPath = resource.fsPath;
        // Apply backend OS-specific formatting to the path since URI.fsPath uses the frontend's OS
        if (isWindowsFrontend && os !== OperatingSystem.Windows) {
            originalPath = originalPath.replace(/\\/g, '/');
            if (
                os === OperatingSystem.Linux &&
                resource.scheme === Schemas.file &&
                /^[a-z]:\//i.test(originalPath) &&
                backend &&
                getRemoteName(backend.remoteAuthority) === 'wsl'
            ) {
                originalPath = await backend.getWslPath(originalPath, 'win-to-unix');
            }
        } else if (!isWindowsFrontend && os === OperatingSystem.Windows) {
            originalPath = originalPath.replace(/\//g, '\\');
        }
    }

    // Control characters such as a carriage return would submit the line early
    originalPath = originalPath.replace(/\p{Cc}/gu, '');

    if (!executable) {
        return originalPath;
    }

    const hasSpace = originalPath.includes(' ');
    const hasParens = originalPath.includes('(') || originalPath.includes(')');

    const pathBasename = path.basename(executable, '.exe');
    const isPowerShell =
        pathBasename === 'pwsh' || title === 'pwsh' || pathBasename === 'powershell' || title === 'powershell';

    if (isPowerShell && (hasSpace || originalPath.includes(`'`))) {
        return `& '${originalPath.replace(/'/g, `''`)}'`;
    }

    if (hasParens && isPowerShell) {
        return `& '${originalPath}'`;
    }

    if (os === OperatingSystem.Windows) {
        // 17063 is the build number where wsl path was introduced.
        // Update Windows uriPath to be executed in WSL.
        if (shellType !== undefined) {
            if (shellType === WindowsShellType.GitBash) {
                return escapeNonWindowsPath(originalPath.replace(/\\/g, '/'), shellType);
            } else if (shellType === WindowsShellType.Wsl) {
                return backend?.getWslPath(originalPath, 'win-to-unix') || originalPath;
            } else if (hasSpace) {
                return `"${originalPath}"`;
            }
            return originalPath;
        }
        const lowerExecutable = executable.toLowerCase();
        if (
            lowerExecutable.includes('wsl') ||
            (lowerExecutable.includes('bash.exe') && !lowerExecutable.toLowerCase().includes('git'))
        ) {
            return backend?.getWslPath(originalPath, 'win-to-unix') || originalPath;
        } else if (hasSpace) {
            return `"${originalPath}"`;
        }
        return originalPath;
    }

    return escapeNonWindowsPath(originalPath, shellType);
}

export function getWorkspaceForTerminal(
    cwd: URI | string | undefined,
    workspaceContextService: IWorkspaceContextService,
    historyService: IHistoryService
): IWorkspaceFolder | undefined {
    const cwdUri = isString(cwd) ? URI.parse(cwd) : cwd;
    let workspaceFolder = cwdUri ? (workspaceContextService.getWorkspaceFolder(cwdUri) ?? undefined) : undefined;
    if (!workspaceFolder) {
        // fallback to last active workspace if cwd is not available or it is not in workspace
        // TOOD: last active workspace is known to be unreliable, we should remove this fallback eventually
        const activeWorkspaceRootUri = historyService.getLastActiveWorkspaceRoot();
        workspaceFolder = activeWorkspaceRootUri
            ? (workspaceContextService.getWorkspaceFolder(activeWorkspaceRootUri) ?? undefined)
            : undefined;
    }
    return workspaceFolder;
}

export async function getUriLabelForShell(
    uri: URI | string,
    backend: Pick<ITerminalBackend, 'getWslPath'>,
    shellType?: TerminalShellType,
    os?: OperatingSystem,
    isWindowsFrontend: boolean = isWindows
): Promise<string> {
    let path = isString(uri) ? uri : uri.fsPath;
    if (os === OperatingSystem.Windows) {
        if (shellType === WindowsShellType.Wsl) {
            return backend.getWslPath(path.replaceAll('/', '\\'), 'win-to-unix');
        } else if (shellType === WindowsShellType.GitBash) {
            // Convert \ to / and replace 'c:\' with '/c/'.
            return path.replaceAll('\\', '/').replace(/^([a-zA-Z]):\//, '/$1/');
        } else {
            // If the frontend is not Windows but the terminal is, convert / to \.
            path = isString(uri) ? path : uriToFsPath(uri, true);
            return !isWindowsFrontend ? path.replaceAll('/', '\\') : path;
        }
    } else {
        // If the frontend is Windows but the terminal is not, convert \ to /.
        return isWindowsFrontend ? path.replaceAll('\\', '/') : path;
    }
}

/**
 * Gets the unified duration to wait for shell integration after the terminal launches before
 * declaring the terminal lacks shell integration.
 */
export function getShellIntegrationTimeout(
    configurationService: IConfigurationService,
    siInjectionEnabled: boolean,
    isRemote: boolean,
    processReadyTimestamp?: number
): number {
    const timeoutValue = configurationService.getValue<unknown>(TerminalSettingId.ShellIntegrationTimeout);
    let timeoutMs: number;
    if (isNumber(timeoutValue) && timeoutValue === ShellIntegrationTimeoutOverride.DisableForTests) {
        // Used for tests
        timeoutMs = 0;
    } else if (!isNumber(timeoutValue) || timeoutValue < 0) {
        timeoutMs = siInjectionEnabled ? 5000 : isRemote ? 3000 : 2000;
    } else if (timeoutValue === 0) {
        timeoutMs = 0;
    } else {
        timeoutMs = Math.max(timeoutValue, 500);
    }

    // Adjust timeout based on how long the process has already been running
    if (processReadyTimestamp !== undefined) {
        const elapsed = Date.now() - processReadyTimestamp;
        timeoutMs = Math.max(0, timeoutMs - elapsed);
    }

    return timeoutMs;
}
