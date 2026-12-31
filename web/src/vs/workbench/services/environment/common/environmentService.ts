/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '@vswork/core/common/uri.js';
import { IEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { refineServiceDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import { IPath } from '@vswork/platform/window/common/window.js';

export const IWorkbenchEnvironmentService = refineServiceDecorator<IEnvironmentService, IWorkbenchEnvironmentService>(
    IEnvironmentService
);

/**
 * A workbench specific environment service that is only present in workbench
 * layer.
 */
export interface IWorkbenchEnvironmentService extends IEnvironmentService {
    // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
    // NOTE: KEEP THIS INTERFACE AS SMALL AS POSSIBLE. AS SUCH:
    //       PUT NON-WEB PROPERTIES INTO THE NATIVE WORKBENCH
    //       ENVIRONMENT SERVICE
    // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!

    // --- Paths
    readonly logFile: URI;
    readonly windowLogsPath: URI;
    readonly extHostLogsPath: URI;

    // --- Extensions
    readonly extensionEnabledProposedApi?: string[];

    // --- Config
    readonly remoteAuthority?: string;
    readonly skipWelcome: boolean;
    readonly disableWorkspaceTrust: boolean;
    readonly isSessionsWindow: boolean;
    readonly webviewExternalEndpoint: string;

    // --- Development
    readonly debugRenderer: boolean;
    readonly logExtensionHostCommunication?: boolean;
    readonly enableSmokeTestDriver?: boolean;
    readonly profDurationMarkers?: string[];

    // --- Editors to open
    readonly filesToOpenOrCreate?: IPath[] | undefined;
    readonly filesToDiff?: IPath[] | undefined;
    readonly filesToMerge?: IPath[] | undefined;

    // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
    // NOTE: KEEP THIS INTERFACE AS SMALL AS POSSIBLE. AS SUCH:
    //       - PUT NON-WEB PROPERTIES INTO NATIVE WB ENV SERVICE
    // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
}
