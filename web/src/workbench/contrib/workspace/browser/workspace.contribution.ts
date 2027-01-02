/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@/base/common/codicons.js';
import { MarkdownString } from '@/base/common/htmlContent.js';
import { Disposable } from '@/base/common/lifecycle.js';
import { localize } from '@/nls.js';
import { AGENT_HOST_SCHEME } from '@/platform/agentHost/common/agentHostUri.js';
import { ICommandService } from '@/platform/commands/common/commands.js';
import { IDialogService } from '@/platform/dialogs/common/dialogs.js';
import { ILabelService } from '@/platform/label/common/label.js';
import { Severity } from '@/platform/notification/common/notification.js';
import { IProductService } from '@/platform/product/common/productService.js';
import {
    isSingleFolderWorkspaceIdentifier,
    IWorkspaceContextService,
    toWorkspaceIdentifier,
    WorkbenchState
} from '@/platform/workspace/common/workspace.js';
import {
    IWorkspaceTrustManagementService,
    IWorkspaceTrustRequestService,
    WorkspaceTrustUriResponse
} from '@/platform/workspace/common/workspaceTrust.js';
import { IWorkbenchEnvironmentService } from '@/workbench/services/environment/common/environmentService.js';
import { MANAGE_TRUST_COMMAND_ID } from '@/workbench/contrib/workspace/common/workspace.js';

/**
 * Returns a trust note string for the sessions window explaining that trusting
 * a folder/workspace also persists trust to the parent VS Code install.
 * Returns `undefined` when not running in the sessions window.
 */
function getSessionsWindowTrustNote(
    environmentService: IWorkbenchEnvironmentService,
    productService: IProductService,
    isWorkspace: boolean,
    isFolders = false
): string | undefined {
    if (!environmentService.isSessionsWindow) {
        return undefined;
    }
    if (isFolders) {
        return localize(
            'sessionsWindowFoldersTrustNote',
            'Trusting these folders will also mark them as trusted in {0}.',
            productService.nameLong
        );
    }
    if (isWorkspace) {
        return localize(
            'sessionsWindowWorkspaceTrustNote',
            'Trusting this workspace will also mark it as trusted in {0}.',
            productService.nameLong
        );
    }
    return localize(
        'sessionsWindowFolderTrustNote',
        'Trusting this folder will also mark it as trusted in {0}.',
        productService.nameLong
    );
}

export class WorkspaceTrustRequestHandler extends Disposable {
    constructor(
        @IDialogService private readonly dialogService: IDialogService,
        @ICommandService private readonly commandService: ICommandService,
        @ILabelService private readonly labelService: ILabelService,
        @IWorkspaceContextService
        private readonly workspaceContextService: IWorkspaceContextService,
        @IWorkspaceTrustManagementService
        private readonly workspaceTrustManagementService: IWorkspaceTrustManagementService,
        @IWorkspaceTrustRequestService
        private readonly workspaceTrustRequestService: IWorkspaceTrustRequestService,
        @IWorkbenchEnvironmentService
        private readonly environmentService: IWorkbenchEnvironmentService,
        @IProductService private readonly productService: IProductService
    ) {
        super();

        this.registerListeners();
    }

    private get useWorkspaceLanguage(): boolean {
        return !isSingleFolderWorkspaceIdentifier(toWorkspaceIdentifier(this.workspaceContextService.getWorkspace()));
    }

    private registerListeners(): void {
        // Open files trust request
        this._register(
            this.workspaceTrustRequestService.onDidInitiateOpenFilesTrustRequest(async () => {
                await this.workspaceTrustManagementService.workspaceResolved;

                // Details
                const markdownDetails = [
                    this.workspaceContextService.getWorkbenchState() !== WorkbenchState.EMPTY
                        ? localize(
                              'openLooseFileWorkspaceDetails',
                              'You are trying to open untrusted files in a workspace which is trusted.'
                          )
                        : localize(
                              'openLooseFileWindowDetails',
                              'You are trying to open untrusted files in a window which is trusted.'
                          ),
                    localize(
                        'openLooseFileLearnMore',
                        "If you don't want to open untrusted files, we recommend to open them in Restricted Mode in a new window as the files may be malicious. See [our docs](https://aka.ms/vscode-workspace-trust) to learn more."
                    )
                ];

                // Dialog
                await this.dialogService.prompt<void>({
                    type: Severity.Info,
                    message:
                        this.workspaceContextService.getWorkbenchState() !== WorkbenchState.EMPTY
                            ? localize(
                                  'openLooseFileWorkspaceMesssage',
                                  'Do you want to allow untrusted files in this workspace?'
                              )
                            : localize(
                                  'openLooseFileWindowMesssage',
                                  'Do you want to allow untrusted files in this window?'
                              ),
                    buttons: [
                        {
                            label: localize({ key: 'open', comment: ['&& denotes a mnemonic'] }, '&&Open'),
                            run: ({ checkboxChecked }) =>
                                this.workspaceTrustRequestService.completeOpenFilesTrustRequest(
                                    WorkspaceTrustUriResponse.Open,
                                    !!checkboxChecked
                                )
                        },
                        {
                            label: localize(
                                { key: 'newWindow', comment: ['&& denotes a mnemonic'] },
                                'Open in &&Restricted Mode'
                            ),
                            run: ({ checkboxChecked }) =>
                                this.workspaceTrustRequestService.completeOpenFilesTrustRequest(
                                    WorkspaceTrustUriResponse.OpenInNewWindow,
                                    !!checkboxChecked
                                )
                        }
                    ],
                    cancelButton: {
                        run: () =>
                            this.workspaceTrustRequestService.completeOpenFilesTrustRequest(
                                WorkspaceTrustUriResponse.Cancel
                            )
                    },
                    checkbox: {
                        label: localize('openLooseFileWorkspaceCheckbox', 'Remember my decision for all workspaces'),
                        checked: false
                    },
                    custom: {
                        icon: Codicon.shield,
                        markdownDetails: markdownDetails.map((md) => {
                            return { markdown: new MarkdownString(md) };
                        })
                    }
                });
            })
        );

        // Resources trust request
        this._register(
            this.workspaceTrustRequestService.onDidInitiateResourcesTrustRequest(async (options) => {
                await this.workspaceTrustManagementService.workspaceResolved;

                // The folders not yet trusted, asked for together; the saved workspace file they are in is trusted with them but
                // listed only when it is all that is left to trust
                const folders = options.uris ?? [options.uri];
                const uris = !folders.length && options.workspaceFile ? [options.workspaceFile] : folders;
                const isWorkspace = uris !== folders;
                const isFolders = folders.length > 1;
                const choose = (folder: string, severalFolders: string, workspace: string) =>
                    isWorkspace ? workspace : isFolders ? severalFolders : folder;

                // Details
                const markdownDetails = [
                    isWorkspace
                        ? localize(
                              'resourcesTrustWorkspaceDetails',
                              'You are trying to open an untrusted workspace. Do you trust the authors of this content?'
                          )
                        : ((isFolders ? options.pluralMessage : undefined) ??
                          options?.message ??
                          (isFolders
                              ? localize(
                                    'resourcesTrustFoldersDetails',
                                    'You are trying to open untrusted folders. Do you trust the authors of this content?'
                                )
                              : localize(
                                    'resourcesTrustDetails',
                                    'You are trying to open an untrusted folder. Do you trust the authors of this content?'
                                ))),
                    localize(
                        'resourcesTrustLearnMore',
                        "If you don't trust the authors of these files, we recommend not continuing as the files may be malicious. See [our docs](https://aka.ms/vscode-workspace-trust) to learn more."
                    ),
                    ...uris.map((uri) => `\`${this.labelService.getUriLabel(uri)}\``)
                ];

                if (options.remoteHostLabel) {
                    const remoteHostLabel = `\`${options.remoteHostLabel.replace(/`/g, '').replace(/\s+/g, ' ').trim()}\``;
                    markdownDetails.push(
                        choose(
                            localize(
                                'resourcesTrustRemoteEnvironment',
                                'This folder is hosted on the remote agent environment {0}.',
                                remoteHostLabel
                            ),
                            localize(
                                'resourcesTrustFoldersRemoteEnvironment',
                                'These folders are hosted on the remote agent environment {0}.',
                                remoteHostLabel
                            ),
                            localize(
                                'resourcesTrustWorkspaceRemoteEnvironment',
                                'This workspace is hosted on the remote agent environment {0}.',
                                remoteHostLabel
                            )
                        ),
                        choose(
                            localize(
                                'resourcesTrustRemoteScope',
                                'Your decision is saved in {0} on this computer and lets agent sessions read, modify, and run commands in this folder on {1}. It does not change any trust settings on the remote environment.',
                                this.productService.nameLong,
                                remoteHostLabel
                            ),
                            localize(
                                'resourcesTrustFoldersRemoteScope',
                                'Your decision is saved in {0} on this computer and lets agent sessions read, modify, and run commands in these folders on {1}. It does not change any trust settings on the remote environment.',
                                this.productService.nameLong,
                                remoteHostLabel
                            ),
                            localize(
                                'resourcesTrustWorkspaceRemoteScope',
                                'Your decision is saved in {0} on this computer and lets agent sessions read, modify, and run commands in this workspace on {1}. It does not change any trust settings on the remote environment.',
                                this.productService.nameLong,
                                remoteHostLabel
                            )
                        )
                    );
                } else if (options.uri.scheme === AGENT_HOST_SCHEME) {
                    markdownDetails.push(
                        choose(
                            localize(
                                'resourcesTrustUnnamedRemoteEnvironment',
                                'This folder is hosted on a remote agent environment.'
                            ),
                            localize(
                                'resourcesTrustFoldersUnnamedRemoteEnvironment',
                                'These folders are hosted on a remote agent environment.'
                            ),
                            localize(
                                'resourcesTrustWorkspaceUnnamedRemoteEnvironment',
                                'This workspace is hosted on a remote agent environment.'
                            )
                        ),
                        choose(
                            localize(
                                'resourcesTrustUnnamedRemoteScope',
                                'Your decision is saved in {0} on this computer and lets agent sessions read, modify, and run commands in this folder. It does not change any trust settings on the remote environment.',
                                this.productService.nameLong
                            ),
                            localize(
                                'resourcesTrustFoldersUnnamedRemoteScope',
                                'Your decision is saved in {0} on this computer and lets agent sessions read, modify, and run commands in these folders. It does not change any trust settings on the remote environment.',
                                this.productService.nameLong
                            ),
                            localize(
                                'resourcesTrustWorkspaceUnnamedRemoteScope',
                                'Your decision is saved in {0} on this computer and lets agent sessions read, modify, and run commands in this workspace. It does not change any trust settings on the remote environment.',
                                this.productService.nameLong
                            )
                        )
                    );
                } else {
                    const sessionsTrustNote = getSessionsWindowTrustNote(
                        this.environmentService,
                        this.productService,
                        isWorkspace,
                        isFolders
                    );
                    if (sessionsTrustNote) {
                        markdownDetails.push(sessionsTrustNote);
                    }
                }

                // Dialog
                await this.dialogService.prompt<void>({
                    type: Severity.Info,
                    message: choose(
                        localize('resourcesTrustMessage', 'Do you trust the authors of the files in this folder?'),
                        localize(
                            'resourcesTrustFoldersMessage',
                            'Do you trust the authors of the files in these folders?'
                        ),
                        localize(
                            'resourcesTrustWorkspaceMessage',
                            'Do you trust the authors of the files in this workspace?'
                        )
                    ),
                    buttons: [
                        {
                            label: choose(
                                localize(
                                    { key: 'trustResources', comment: ['&& denotes a mnemonic'] },
                                    '&&Trust Folder & Continue'
                                ),
                                localize(
                                    { key: 'trustFoldersResources', comment: ['&& denotes a mnemonic'] },
                                    '&&Trust Folders & Continue'
                                ),
                                localize(
                                    { key: 'trustWorkspaceResources', comment: ['&& denotes a mnemonic'] },
                                    '&&Trust Workspace & Continue'
                                )
                            ),
                            run: () =>
                                this.workspaceTrustRequestService.completeResourcesTrustRequest(
                                    options.uri,
                                    WorkspaceTrustUriResponse.Open
                                )
                        }
                    ],
                    cancelButton: {
                        run: () =>
                            this.workspaceTrustRequestService.completeResourcesTrustRequest(
                                options.uri,
                                WorkspaceTrustUriResponse.Cancel
                            )
                    },
                    custom: {
                        icon: Codicon.shield,
                        markdownDetails: markdownDetails.map((md) => {
                            return { markdown: new MarkdownString(md) };
                        })
                    }
                });
            })
        );

        // Workspace trust request
        this._register(
            this.workspaceTrustRequestService.onDidInitiateWorkspaceTrustRequest(async (requestOptions) => {
                await this.workspaceTrustManagementService.workspaceResolved;

                // Title
                const message = this.useWorkspaceLanguage
                    ? localize('workspaceTrust', 'Do you trust the authors of the files in this workspace?')
                    : localize('folderTrust', 'Do you trust the authors of the files in this folder?');

                // Message
                const defaultDetails = localize(
                    'immediateTrustRequestMessage',
                    'A feature you are trying to use may be a security risk if you do not trust the source of the files or folders you currently have open.'
                );
                const details = requestOptions?.message ?? defaultDetails;

                // Buttons
                const buttons = requestOptions?.buttons ?? [
                    {
                        label: this.useWorkspaceLanguage
                            ? localize(
                                  { key: 'grantWorkspaceTrustButton', comment: ['&& denotes a mnemonic'] },
                                  '&&Trust Workspace & Continue'
                              )
                            : localize(
                                  { key: 'grantFolderTrustButton', comment: ['&& denotes a mnemonic'] },
                                  '&&Trust Folder & Continue'
                              ),
                        type: 'ContinueWithTrust'
                    },
                    {
                        label: localize(
                            { key: 'manageWorkspaceTrustButton', comment: ['&& denotes a mnemonic'] },
                            '&&Manage'
                        ),
                        type: 'Manage'
                    }
                ];

                // Add Cancel button if not provided
                if (!buttons.some((b) => b.type === 'Cancel')) {
                    buttons.push({ label: localize('cancelWorkspaceTrustButton', 'Cancel'), type: 'Cancel' });
                }

                // Dialog
                const markdownDetails = [
                    { markdown: new MarkdownString(details) },
                    {
                        markdown: new MarkdownString(
                            localize(
                                'immediateTrustRequestLearnMore',
                                "If you don't trust the authors of these files, we do not recommend continuing as the files may be malicious. See [our docs](https://aka.ms/vscode-workspace-trust) to learn more."
                            )
                        )
                    }
                ];
                const sessionsTrustNote = getSessionsWindowTrustNote(
                    this.environmentService,
                    this.productService,
                    this.useWorkspaceLanguage
                );
                if (sessionsTrustNote) {
                    markdownDetails.push({ markdown: new MarkdownString(sessionsTrustNote) });
                }
                const { result } = await this.dialogService.prompt({
                    type: Severity.Info,
                    message,
                    custom: { icon: Codicon.shield, markdownDetails },
                    buttons: buttons
                        .filter((b) => b.type !== 'Cancel')
                        .map((button) => {
                            return { label: button.label, run: () => button.type };
                        }),
                    cancelButton: (() => {
                        const cancelButton = buttons.find((b) => b.type === 'Cancel');
                        if (!cancelButton) {
                            return undefined;
                        }

                        return { label: cancelButton.label, run: () => cancelButton.type };
                    })()
                });

                // Dialog result
                switch (result) {
                    case 'ContinueWithTrust':
                        await this.workspaceTrustRequestService.completeWorkspaceTrustRequest(true);
                        break;
                    case 'ContinueWithoutTrust':
                        await this.workspaceTrustRequestService.completeWorkspaceTrustRequest(undefined);
                        break;
                    case 'Manage':
                        this.workspaceTrustRequestService.cancelWorkspaceTrustRequest();
                        await this.commandService.executeCommand(MANAGE_TRUST_COMMAND_ID);
                        break;
                    case 'Cancel':
                        this.workspaceTrustRequestService.cancelWorkspaceTrustRequest();
                        break;
                }
            })
        );
    }
}
