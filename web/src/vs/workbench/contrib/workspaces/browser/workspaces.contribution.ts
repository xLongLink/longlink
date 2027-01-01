/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { isEqual, joinPath } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { ServicesAccessor } from '@vswork/editor/browser/editorExtensions.js';
import { Action2, MenuId, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import {
    INeverShowAgainOptions,
    INotificationService,
    NeverShowAgainScope,
    NotificationPriority,
    Severity
} from '@vswork/platform/notification/common/notification.js';
import { NotificationText } from '@vswork/platform/notification/common/notificationMessage.js';
import { IQuickInputService, IQuickPickItem } from '@vswork/platform/quickinput/common/quickInput.js';
import { IStorageService, StorageScope } from '@vswork/platform/storage/common/storage.js';
import { isVirtualWorkspace } from '@vswork/platform/workspace/common/virtualWorkspace.js';
import {
    hasWorkspaceFileExtension,
    IWorkspaceContextService,
    WorkbenchState,
    WORKSPACE_SUFFIX
} from '@vswork/platform/workspace/common/workspace.js';

import {
    ActiveEditorContext,
    IsSessionsWindowContext,
    ResourceContextKey,
    TemporaryWorkspaceContext
} from '@/vs/workbench/common/contextkeys.js';
import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@/vs/workbench/common/contributions.js';
import { IHostService } from '@/vs/workbench/services/host/browser/host.js';
import { TEXT_FILE_EDITOR_ID } from '@/vs/workbench/contrib/files/common/files.js';
import '@/vs/workbench/contrib/workspaces/browser/recentRemoteFolderPruner.js';
import { FolderLocationStatusBarContribution } from '@/vs/workbench/contrib/workspaces/browser/folderLocationStatusBar.js';
import { FolderLocationTitleBadgeContribution } from '@/vs/workbench/contrib/workspaces/browser/folderLocationTitleBadge.js';

/**
 * A workbench contribution that will look for `.code-workspace` files in the root of the
 * workspace folder and open a notification to suggest to open one of the workspaces.
 */
export class WorkspacesFinderContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.workspacesFinder';

    constructor(
        @IWorkspaceContextService
        private readonly contextService: IWorkspaceContextService,
        @INotificationService
        private readonly notificationService: INotificationService,
        @IFileService private readonly fileService: IFileService,
        @IQuickInputService private readonly quickInputService: IQuickInputService,
        @IHostService private readonly hostService: IHostService,
        @IStorageService private readonly storageService: IStorageService
    ) {
        super();

        this.findWorkspaces()?.catch(onUnexpectedError);
    }

    private async findWorkspaces(): Promise<void> {
        const folder = this.contextService.getWorkspace().folders[0];
        if (
            !folder ||
            this.contextService.getWorkbenchState() !== WorkbenchState.FOLDER ||
            isVirtualWorkspace(this.contextService.getWorkspace())
        ) {
            return; // require a single (non virtual) root folder
        }

        const rootFileNames = (await this.fileService.resolve(folder.uri)).children?.map((child) => child.name);
        if (Array.isArray(rootFileNames)) {
            const workspaceFiles = rootFileNames.filter(hasWorkspaceFileExtension);
            if (workspaceFiles.length > 0) {
                this.doHandleWorkspaceFiles(folder.uri, workspaceFiles);
            }
        }
    }

    private doHandleWorkspaceFiles(folder: URI, workspaces: string[]): void {
        const neverShowAgain: INeverShowAgainOptions = {
            id: 'workspaces.dontPromptToOpen',
            scope: NeverShowAgainScope.WORKSPACE,
            isSecondary: true
        };
        const learnMoreLink = NotificationText.link(
            localize('workspaceFilesLearnMore', 'Learn more'),
            'https://go.microsoft.com/fwlink/?linkid=2025315'
        );

        // Prompt to open one workspace
        if (workspaces.length === 1) {
            const workspaceFile = workspaces[0];

            this.notificationService.prompt(
                Severity.Info,
                NotificationText.format(
                    localize(
                        'foundWorkspaceLinked',
                        "This folder contains a workspace file '{0}'. Do you want to open it? {1} about workspace files."
                    ),
                    workspaceFile,
                    learnMoreLink
                ),
                [
                    {
                        label: localize('openWorkspace', 'Open Workspace'),
                        run: () => this.hostService.openWindow([{ workspaceUri: joinPath(folder, workspaceFile) }])
                    }
                ],
                {
                    neverShowAgain,
                    priority: !this.storageService.isNew(StorageScope.WORKSPACE)
                        ? NotificationPriority.SILENT
                        : NotificationPriority.OPTIONAL // https://github.com/microsoft/vscode/issues/125315
                }
            );
        }

        // Prompt to select a workspace from many
        else if (workspaces.length > 1) {
            this.notificationService.prompt(
                Severity.Info,
                NotificationText.format(
                    localize(
                        'foundWorkspacesLinked',
                        'This folder contains multiple workspace files. Do you want to open one? {0} about workspace files.'
                    ),
                    learnMoreLink
                ),
                [
                    {
                        label: localize('selectWorkspace', 'Select Workspace'),
                        run: () => {
                            this.quickInputService
                                .pick(
                                    workspaces.map((workspace) => ({ label: workspace }) satisfies IQuickPickItem),
                                    { placeHolder: localize('selectToOpen', 'Select a workspace to open') }
                                )
                                .then((pick) => {
                                    if (pick) {
                                        this.hostService
                                            .openWindow([{ workspaceUri: joinPath(folder, pick.label) }])
                                            ?.catch(onUnexpectedError);
                                    }
                                })
                                .catch(onUnexpectedError);
                        }
                    }
                ],
                {
                    neverShowAgain,
                    priority: !this.storageService.isNew(StorageScope.WORKSPACE)
                        ? NotificationPriority.SILENT
                        : NotificationPriority.OPTIONAL // https://github.com/microsoft/vscode/issues/125315
                }
            );
        }
    }
}

registerWorkbenchContribution2(
    WorkspacesFinderContribution.ID,
    WorkspacesFinderContribution,
    WorkbenchPhase.Eventually
);
registerWorkbenchContribution2(
    FolderLocationStatusBarContribution.ID,
    FolderLocationStatusBarContribution,
    WorkbenchPhase.AfterRestored
);
registerWorkbenchContribution2(
    FolderLocationTitleBadgeContribution.ID,
    FolderLocationTitleBadgeContribution,
    WorkbenchPhase.AfterRestored
);

// Render "Open Workspace" button in *.code-workspace files

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'workbench.action.openWorkspaceFromEditor',
                title: localize2('openWorkspace', 'Open Workspace'),
                f1: false,
                menu: {
                    id: MenuId.EditorContent,
                    when: ContextKeyExpr.and(
                        ResourceContextKey.Extension.isEqualTo(WORKSPACE_SUFFIX),
                        ActiveEditorContext.isEqualTo(TEXT_FILE_EDITOR_ID),
                        TemporaryWorkspaceContext.toNegated(),
                        IsSessionsWindowContext.toNegated()
                    )
                }
            });
        }

        async run(accessor: ServicesAccessor, uri: URI): Promise<void> {
            const hostService = accessor.get(IHostService);
            const contextService = accessor.get(IWorkspaceContextService);
            const notificationService = accessor.get(INotificationService);

            if (contextService.getWorkbenchState() === WorkbenchState.WORKSPACE) {
                const workspaceConfiguration = contextService.getWorkspace().configuration;
                if (workspaceConfiguration && isEqual(workspaceConfiguration, uri)) {
                    notificationService.info(localize('alreadyOpen', 'This workspace is already open.'));

                    return; // workspace already opened
                }
            }

            return hostService.openWindow([{ workspaceUri: uri }]);
        }
    }
);
