/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { RunOnceScheduler } from '@/vs/base/common/async.js';
import { onUnexpectedError } from '@/vs/base/common/errors.js';
import { Disposable, dispose, IDisposable, toDisposable } from '@/vs/base/common/lifecycle.js';
import { isEqual } from '@/vs/base/common/resources.js';
import { URI } from '@/vs/base/common/uri.js';
import { localize } from '@/vs/nls.js';
import {
    ConfigurationTarget,
    IConfigurationChangeEvent,
    IConfigurationService
} from '@/vs/platform/configuration/common/configuration.js';
import { IDialogService } from '@/vs/platform/dialogs/common/dialogs.js';
import { IProductService } from '@/vs/platform/product/common/productService.js';
import {
    IUserDataSyncEnablementService,
    IUserDataSyncService,
    SyncStatus
} from '@/vs/platform/userDataSync/common/userDataSync.js';
import {
    IWorkspaceContextService,
    WorkbenchMode,
    WorkbenchState
} from '@/vs/platform/workspace/common/workspace.js';

import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@/vs/workbench/common/contributions.js';
import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { IHostService } from '@/vs/workbench/services/host/browser/host.js';
import { IUserDataSyncWorkbenchService } from '@/vs/workbench/services/userDataSync/common/userDataSync.js';

export class SettingsChangeRelauncher extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.settingsChangeRelauncher';

    private readonly settings = new Map<string, boolean | undefined>([['telemetry.feedback.enabled', undefined]]);

    constructor(
        @IHostService private readonly hostService: IHostService,
        @IConfigurationService
        private readonly configurationService: IConfigurationService,
        @IUserDataSyncService
        private readonly userDataSyncService: IUserDataSyncService,
        @IUserDataSyncEnablementService
        private readonly userDataSyncEnablementService: IUserDataSyncEnablementService,
        @IUserDataSyncWorkbenchService
        userDataSyncWorkbenchService: IUserDataSyncWorkbenchService,
        @IProductService private readonly productService: IProductService,
        @IDialogService private readonly dialogService: IDialogService
    ) {
        super();

        if (productService.quality !== 'stable') this.settings.set('_extensionsGallery.enablePPE', undefined);
        this.update(false);
        this._register(this.configurationService.onDidChangeConfiguration((e) => this.onConfigurationChange(e)));
        this._register(userDataSyncWorkbenchService.onDidTurnOnSync((_e) => this.update(true)));
    }

    private onConfigurationChange(e: IConfigurationChangeEvent): void {
        if (![...this.settings.keys()].some((key) => e.affectsConfiguration(key))) {
            return;
        }

        // Skip if turning on sync is in progress
        if (this.isTurningOnSyncInProgress()) {
            return;
        }

        this.update(e.source !== ConfigurationTarget.DEFAULT /* do not ask to relaunch if defaults changed */);
    }

    private isTurningOnSyncInProgress(): boolean {
        return (
            !this.userDataSyncEnablementService.isEnabled() && this.userDataSyncService.status === SyncStatus.Syncing
        );
    }

    private update(askToRelaunch: boolean): void {
        let changed = false;

        for (const [key, previous] of this.settings) {
            const value = this.configurationService.getValue<unknown>(key);
            if (typeof value === 'boolean' && value !== previous) {
                this.settings.set(key, value);
                changed = true;
            }
        }
        if (askToRelaunch && changed && this.hostService.hasFocus) {
            void this.confirmReload().catch(onUnexpectedError);
        }
    }

    private async confirmReload(): Promise<void> {
        const { confirmed } = await this.dialogService.confirm({
            message: localize('relaunchSettingMessageWeb', 'A setting has changed that requires a reload to take effect.'),
            detail: localize(
                'relaunchSettingDetailWeb',
                'Press the reload button to reload {0} and enable the setting.',
                this.productService.nameLong
            ),
            primaryButton: localize({ key: 'restartWeb', comment: ['&& denotes a mnemonic'] }, '&&Reload')
        });
        if (confirmed) await this.hostService.restart();
    }
}

export class WorkspaceChangeExtHostRelauncher extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.workspaceChangeExtHostRelauncher';

    private firstFolderResource?: URI;
    private extensionHostRestarter: RunOnceScheduler;

    private onDidChangeWorkspaceFoldersUnbind: IDisposable | undefined;

    constructor(
        @IWorkspaceContextService
        private readonly contextService: IWorkspaceContextService,
        @IHostService hostService: IHostService,
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService
    ) {
        super();

        this.extensionHostRestarter = this._register(
            new RunOnceScheduler(() => {
                if (environmentService.extensionTestsLocationURI) {
                    return; // no restart when in tests: see https://github.com/microsoft/vscode/issues/66936
                }

                if (environmentService.isSessionsWindow) {
                    return; // no restart for sessions window
                }

                if (this.contextService.getWorkbenchMode() === WorkbenchMode.Agents) {
                    return; // no restart while the folders follow the focused session in Agents mode
                }

                if (environmentService.remoteAuthority) {
                    hostService.reload()?.catch(onUnexpectedError); // TODO@aeschli, workaround
                }
            }, 10)
        );

        this.contextService
            .getCompleteWorkspace()
            .then((workspace) => {
                this.firstFolderResource = workspace.folders.length > 0 ? workspace.folders[0].uri : undefined;
                this.handleWorkbenchState();
                this._register(
                    this.contextService.onDidChangeWorkbenchState(() => setTimeout(() => this.handleWorkbenchState()))
                );
            })
            .catch(onUnexpectedError);

        this._register(
            toDisposable(() => {
                this.onDidChangeWorkspaceFoldersUnbind?.dispose();
            })
        );
    }

    private handleWorkbenchState(): void {
        // React to folder changes when we are in workspace state
        if (this.contextService.getWorkbenchState() === WorkbenchState.WORKSPACE) {
            // Update our known first folder path if we entered workspace
            // Keep the window's own first folder while in Agents mode, whose folders follow the focused session
            if (this.contextService.getWorkbenchMode() === WorkbenchMode.Editor) {
                const workspace = this.contextService.getWorkspace();
                this.firstFolderResource = workspace.folders.length > 0 ? workspace.folders[0].uri : undefined;
            }

            // Install workspace folder listener
            if (!this.onDidChangeWorkspaceFoldersUnbind) {
                this.onDidChangeWorkspaceFoldersUnbind = this.contextService.onDidChangeWorkspaceFolders(() =>
                    this.onDidChangeWorkspaceFolders()
                );
            }
        }

        // Ignore the workspace folder changes in EMPTY or FOLDER state
        else {
            dispose(this.onDidChangeWorkspaceFoldersUnbind);
            this.onDidChangeWorkspaceFoldersUnbind = undefined;
        }
    }

    private onDidChangeWorkspaceFolders(): void {
        const workspace = this.contextService.getWorkspace();

        // Restart extension host if first root folder changed (impact on deprecated workspace.rootPath API)
        const newFirstFolderResource = workspace.folders.length > 0 ? workspace.folders[0].uri : undefined;
        // Agents mode mounts the focused session's folders, and leaving it gives the window its own folders back:
        // neither restarts the extension host
        if (this.contextService.getWorkbenchMode() === WorkbenchMode.Agents) {
            return;
        }

        if (!isEqual(this.firstFolderResource, newFirstFolderResource)) {
            this.firstFolderResource = newFirstFolderResource;

            // Leaving Agents mode in an empty window drops the session's folders (the window is EMPTY again by then)
            if (this.contextService.getWorkbenchState() !== WorkbenchState.WORKSPACE) {
                return;
            }

            this.extensionHostRestarter.schedule(); // buffer calls to extension host restart
        }
    }
}

registerWorkbenchContribution2(SettingsChangeRelauncher.ID, SettingsChangeRelauncher, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(
    WorkspaceChangeExtHostRelauncher.ID,
    WorkspaceChangeExtHostRelauncher,
    WorkbenchPhase.AfterRestored
);
