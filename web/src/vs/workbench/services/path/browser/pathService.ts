/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { dirname } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { IRemoteAgentService } from '@/vs/workbench/services/remote/common/remoteAgentService.js';
import { AbstractPathService, IPathService } from '@/vs/workbench/services/path/common/pathService.js';

export class BrowserPathService extends AbstractPathService {
    constructor(
        @IRemoteAgentService remoteAgentService: IRemoteAgentService,
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService,
        @IWorkspaceContextService contextService: IWorkspaceContextService
    ) {
        super(
            guessLocalUserHome(environmentService, contextService),
            remoteAgentService,
            environmentService,
            contextService
        );
    }
}

function guessLocalUserHome(
    environmentService: IWorkbenchEnvironmentService,
    contextService: IWorkspaceContextService
): URI {
    // In web we do not really have the concept of a "local" user home
    // but we still require it in many places as a fallback. As such,
    // we have to come up with a synthetic location derived from the
    // environment.

    const workspace = contextService.getWorkspace();

    const firstFolder = workspace.folders.at(0);
    if (firstFolder) {
        return firstFolder.uri;
    }

    if (workspace.configuration) {
        return dirname(workspace.configuration);
    }

    // This is not ideal because with a user home location of `/`, all paths
    // will potentially appear with `~/...`, but at this point we really do
    // not have any other good alternative.

    return URI.from({
        scheme: AbstractPathService.findDefaultUriScheme(environmentService, contextService),
        authority: environmentService.remoteAuthority,
        path: '/'
    });
}

registerSingleton(IPathService, BrowserPathService, InstantiationType.Delayed);
