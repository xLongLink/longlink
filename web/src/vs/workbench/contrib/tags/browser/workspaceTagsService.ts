/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '@vswork/core/common/uri.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IWorkspace, WorkbenchState } from '@vswork/platform/workspace/common/workspace.js';

import { IWorkspaceTagsService, Tags } from '@/vs/workbench/contrib/tags/common/workspaceTags.js';

export class NoOpWorkspaceTagsService implements IWorkspaceTagsService {
    declare readonly _serviceBrand: undefined;

    getTags(): Promise<Tags> {
        return Promise.resolve({});
    }

    getTelemetryWorkspaceId(_workspace: IWorkspace, _state: WorkbenchState): Promise<string | undefined> {
        return Promise.resolve(undefined);
    }

    getHashedRemotesFromUri(_workspaceUri: URI, _stripEndingDotGit?: boolean): Promise<string[]> {
        return Promise.resolve([]);
    }
}

registerSingleton(IWorkspaceTagsService, NoOpWorkspaceTagsService, InstantiationType.Delayed);
