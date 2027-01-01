/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@/vs/base/common/async.js';
import { VSBuffer } from '@/vs/base/common/buffer.js';
import { onUnexpectedError } from '@/vs/base/common/errors.js';
import { Emitter } from '@/vs/base/common/event.js';
import { Disposable } from '@/vs/base/common/lifecycle.js';
import { Schemas } from '@/vs/base/common/network.js';
import { joinPath } from '@/vs/base/common/resources.js';
import { URI } from '@/vs/base/common/uri.js';
import { IFolderBackupInfo, IWorkspaceBackupInfo } from '@/vs/platform/backup/common/backup.js';
import { FileOperationError, FileOperationResult, IFileService } from '@/vs/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';
import { ILogService } from '@/vs/platform/log/common/log.js';
import { IStorageService, StorageScope, StorageTarget } from '@/vs/platform/storage/common/storage.js';
import { IUriIdentityService } from '@/vs/platform/uriIdentity/common/uriIdentity.js';
import {
    isTemporaryWorkspace,
    IWorkspaceContextService,
    IWorkspaceFoldersChangeEvent,
    IWorkspaceIdentifier,
    WorkbenchState,
    WORKSPACE_EXTENSION
} from '@/vs/platform/workspace/common/workspace.js';
import { getWorkspaceIdentifier } from '@/vs/platform/workspaces/common/workspaceIdentifier.js';
import {
    getStoredWorkspaceFolder,
    IEnterWorkspaceResult,
    IRecent,
    IRecentlyOpened,
    isRecentFile,
    isRecentFolder,
    isRecentWorkspace,
    IStoredWorkspace,
    IStoredWorkspaceFolder,
    IWorkspaceFolderCreationData,
    IWorkspacesService,
    restoreRecentlyOpened,
    toStoreData
} from '@/vs/platform/workspaces/common/workspaces.js';

import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';

export class BrowserWorkspacesService extends Disposable implements IWorkspacesService {
    static readonly RECENTLY_OPENED_KEY = 'recently.opened';

    declare readonly _serviceBrand: undefined;

    private readonly _onRecentlyOpenedChange = this._register(new Emitter<void>());
    readonly onDidChangeRecentlyOpened = this._onRecentlyOpenedChange.event;

    constructor(
        @IStorageService private readonly storageService: IStorageService,
        @IWorkspaceContextService
        private readonly contextService: IWorkspaceContextService,
        @ILogService private readonly logService: ILogService,
        @IFileService private readonly fileService: IFileService,
        @IWorkbenchEnvironmentService
        private readonly environmentService: IWorkbenchEnvironmentService,
        @IUriIdentityService
        private readonly uriIdentityService: IUriIdentityService
    ) {
        super();

        // Opening a workspace should push it as most
        // recently used to the workspaces history
        this.addWorkspaceToRecentlyOpened();

        this.registerListeners();
    }

    private registerListeners(): void {
        // Storage
        this._register(
            this.storageService.onDidChangeValue(
                StorageScope.APPLICATION,
                BrowserWorkspacesService.RECENTLY_OPENED_KEY,
                this._store
            )(() => this._onRecentlyOpenedChange.fire())
        );

        // Workspace
        this._register(this.contextService.onDidChangeWorkspaceFolders((e) => this.onDidChangeWorkspaceFolders(e)));
    }

    private onDidChangeWorkspaceFolders(e: IWorkspaceFoldersChangeEvent): void {
        if (!isTemporaryWorkspace(this.contextService.getWorkspace())) {
            return;
        }

        // When in a temporary workspace, make sure to track folder changes
        // in the history so that these can later be restored.

        for (const folder of e.added) {
            this.addRecentlyOpened([{ folderUri: folder.uri }])?.catch(onUnexpectedError);
        }
    }

    private addWorkspaceToRecentlyOpened(): void {
        const workspace = this.contextService.getWorkspace();
        const remoteAuthority = this.environmentService.remoteAuthority;
        switch (this.contextService.getWorkbenchState()) {
            case WorkbenchState.FOLDER: {
                this.addRecentlyOpened([
                    { folderUri: workspace.uri ?? workspace.folders[0].uri, remoteAuthority }
                ])?.catch(onUnexpectedError);
                break;
            }
            case WorkbenchState.WORKSPACE:
                this.addRecentlyOpened([
                    { workspace: { id: workspace.id, configPath: workspace.configuration! }, remoteAuthority }
                ])?.catch(onUnexpectedError);
                break;
        }
    }

    //#region Workspaces History

    getRecentlyOpened(): Promise<IRecentlyOpened> {
        return asPromise(() => {
            const recentlyOpenedRaw = this.storageService.get(
                BrowserWorkspacesService.RECENTLY_OPENED_KEY,
                StorageScope.APPLICATION
            );
            if (recentlyOpenedRaw) {
                const recentlyOpened = restoreRecentlyOpened(JSON.parse(recentlyOpenedRaw) as object, this.logService);
                recentlyOpened.workspaces = recentlyOpened.workspaces.filter((recent) => {
                    // In web, unless we are in a temporary workspace, we cannot support
                    // to switch to local folders because this would require a window
                    // reload and local file access only works with explicit user gesture
                    // from the current session.
                    if (
                        isRecentFolder(recent) &&
                        recent.folderUri.scheme === Schemas.file &&
                        !isTemporaryWorkspace(this.contextService.getWorkspace())
                    ) {
                        return false;
                    }

                    // Never offer temporary workspaces in the history
                    if (isRecentWorkspace(recent) && isTemporaryWorkspace(recent.workspace.configPath)) {
                        return false;
                    }

                    return true;
                });

                return recentlyOpened;
            }

            return { workspaces: [], files: [] };
        });
    }

    async addRecentlyOpened(recents: IRecent[]): Promise<void> {
        const recentlyOpened = await this.getRecentlyOpened();

        for (const recent of recents) {
            if (isRecentFile(recent)) {
                if (recent.fileUri.scheme === Schemas.tmp) continue;
                this.doRemoveRecentlyOpened(recentlyOpened, [recent.fileUri]);
                recentlyOpened.files.unshift(recent);
            } else if (isRecentFolder(recent)) {
                if (recent.folderUri.scheme === Schemas.tmp) continue;
                this.doRemoveRecentlyOpened(recentlyOpened, [recent.folderUri]);
                recentlyOpened.workspaces.unshift(recent);
            } else {
                this.doRemoveRecentlyOpened(recentlyOpened, [recent.workspace.configPath]);
                recentlyOpened.workspaces.unshift(recent);
            }
        }

        return this.saveRecentlyOpened(recentlyOpened);
    }

    async removeRecentlyOpened(paths: URI[]): Promise<void> {
        const recentlyOpened = await this.getRecentlyOpened();

        this.doRemoveRecentlyOpened(recentlyOpened, paths);

        return this.saveRecentlyOpened(recentlyOpened);
    }

    private doRemoveRecentlyOpened(recentlyOpened: IRecentlyOpened, paths: URI[]): void {
        recentlyOpened.files = recentlyOpened.files.filter((file) => {
            return !paths.some((path) => path.toString() === file.fileUri.toString());
        });

        recentlyOpened.workspaces = recentlyOpened.workspaces.filter((workspace) => {
            return !paths.some(
                (path) =>
                    path.toString() ===
                    (isRecentFolder(workspace)
                        ? workspace.folderUri.toString()
                        : workspace.workspace.configPath.toString())
            );
        });
    }

    private saveRecentlyOpened(data: IRecentlyOpened): Promise<void> {
        return asPromise(() => {
            return this.storageService.store(
                BrowserWorkspacesService.RECENTLY_OPENED_KEY,
                JSON.stringify(toStoreData(data)),
                StorageScope.APPLICATION,
                StorageTarget.USER
            );
        });
    }

    clearRecentlyOpened(): Promise<void> {
        return asPromise(() => {
            this.storageService.remove(BrowserWorkspacesService.RECENTLY_OPENED_KEY, StorageScope.APPLICATION);
        });
    }

    //#endregion

    //#region Workspace Management

    async enterWorkspace(workspaceUri: URI): Promise<IEnterWorkspaceResult | undefined> {
        return { workspace: await this.getWorkspaceIdentifier(workspaceUri) };
    }

    async createUntitledWorkspace(
        folders?: IWorkspaceFolderCreationData[],
        remoteAuthority?: string
    ): Promise<IWorkspaceIdentifier> {
        const randomId = (Date.now() + Math.round(Math.random() * 1000)).toString();
        const newUntitledWorkspacePath = joinPath(
            this.environmentService.untitledWorkspacesHome,
            `Untitled-${randomId}.${WORKSPACE_EXTENSION}`
        );

        // Build array of workspace folders to store
        const storedWorkspaceFolder: IStoredWorkspaceFolder[] = [];
        if (folders) {
            for (const folder of folders) {
                storedWorkspaceFolder.push(
                    getStoredWorkspaceFolder(
                        folder.uri,
                        true,
                        folder.name,
                        this.environmentService.untitledWorkspacesHome,
                        this.uriIdentityService.extUri
                    )
                );
            }
        }

        // Store at untitled workspaces location
        const storedWorkspace: IStoredWorkspace = { folders: storedWorkspaceFolder, remoteAuthority };
        await this.fileService.writeFile(
            newUntitledWorkspacePath,
            VSBuffer.fromString(JSON.stringify(storedWorkspace, null, '\t'))
        );

        return this.getWorkspaceIdentifier(newUntitledWorkspacePath);
    }

    async deleteUntitledWorkspace(workspace: IWorkspaceIdentifier): Promise<void> {
        try {
            await this.fileService.del(workspace.configPath);
        } catch (error) {
            if ((<FileOperationError>error).fileOperationResult !== FileOperationResult.FILE_NOT_FOUND) {
                throw error; // re-throw any other error than file not found which is OK
            }
        }
    }

    getWorkspaceIdentifier(workspaceUri: URI): Promise<IWorkspaceIdentifier> {
        return asPromise(() => {
            return getWorkspaceIdentifier(workspaceUri);
        });
    }

    //#endregion

    //#region Dirty Workspaces

    getDirtyWorkspaces(): Promise<Array<IWorkspaceBackupInfo | IFolderBackupInfo>> {
        return Promise.resolve([]); // Currently not supported in web
    }

    //#endregion
}

registerSingleton(IWorkspacesService, BrowserWorkspacesService, InstantiationType.Delayed);
