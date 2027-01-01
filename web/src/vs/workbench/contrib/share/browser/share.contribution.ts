/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import '@/vs/workbench/contrib/share/browser/share.css';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { MarkdownString } from '@vswork/core/common/htmlContent.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { Disposable, DisposableStore } from '@vswork/core/common/lifecycle.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { ICodeEditorService } from '@vswork/editor/browser/services/codeEditorService.js';
import { Action2, MenuId, MenuRegistry, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import {
    Extensions as ConfigurationExtensions,
    IConfigurationRegistry
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { Severity } from '@vswork/platform/notification/common/notification.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IProgressService, ProgressLocation } from '@vswork/platform/progress/common/progress.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { workbenchConfigurationNodeBase } from '@/vs/workbench/common/configuration.js';
import { WorkspaceFolderCountContext } from '@/vs/workbench/common/contextkeys.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { EditorResourceAccessor, SideBySideEditor } from '@/vs/workbench/common/editor.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { IShareService } from '@/vs/workbench/contrib/share/common/share.js';
import { ShareProviderCountContext, ShareService } from '@/vs/workbench/contrib/share/browser/shareService.js';

const targetMenus = [
    MenuId.EditorContextShare,
    MenuId.SCMResourceContextShare,
    MenuId.OpenEditorsContextShare,
    MenuId.EditorTitleContextShare,
    MenuId.MenubarShare,
    // MenuId.EditorLineNumberContext, // todo@joyceerhl add share
    MenuId.ExplorerContextShare
];

class ShareWorkbenchContribution extends Disposable {
    static readonly ID = 'workbench.contrib.share.actions';

    private static SHARE_ENABLED_SETTING = 'workbench.experimental.share.enabled';

    private _disposables: DisposableStore | undefined;

    constructor(
        @IShareService private readonly shareService: IShareService,
        @IConfigurationService
        private readonly configurationService: IConfigurationService
    ) {
        super();

        if (this.configurationService.getValue<boolean>(ShareWorkbenchContribution.SHARE_ENABLED_SETTING)) {
            this.registerActions();
        }
        this._register(
            this.configurationService.onDidChangeConfiguration((e) => {
                if (e.affectsConfiguration(ShareWorkbenchContribution.SHARE_ENABLED_SETTING)) {
                    const settingValue = this.configurationService.getValue<boolean>(
                        ShareWorkbenchContribution.SHARE_ENABLED_SETTING
                    );
                    if (settingValue === true && this._disposables === undefined) {
                        this.registerActions();
                    } else if (settingValue === false && this._disposables !== undefined) {
                        this._disposables?.clear();
                        this._disposables = undefined;
                    }
                }
            })
        );
    }

    override dispose(): void {
        super.dispose();
        this._disposables?.dispose();
    }

    private registerActions() {
        if (!this._disposables) {
            this._disposables = new DisposableStore();
        }

        this._disposables.add(
            registerAction2(
                class ShareAction extends Action2 {
                    static readonly ID = 'workbench.action.share';
                    static readonly LABEL = localize2('share', 'Share...');

                    constructor() {
                        super({
                            id: ShareAction.ID,
                            title: ShareAction.LABEL,
                            f1: true,
                            icon: Codicon.linkExternal,
                            precondition: ContextKeyExpr.and(
                                ShareProviderCountContext.notEqualsTo(0),
                                WorkspaceFolderCountContext.notEqualsTo(0)
                            ),
                            keybinding: {
                                weight: KeybindingWeight.WorkbenchContrib,
                                primary: KeyMod.Alt | KeyMod.CtrlCmd | KeyCode.KeyS
                            },
                            menu: [{ id: MenuId.CommandCenter, order: 3 }]
                        });
                    }

                    override async run(accessor: ServicesAccessor, ..._args: unknown[]): Promise<void> {
                        const shareService = accessor.get(IShareService);
                        const activeEditor = accessor.get(IEditorService)?.activeEditor;
                        const resourceUri =
                            (activeEditor &&
                                EditorResourceAccessor.getOriginalUri(activeEditor, {
                                    supportSideBySide: SideBySideEditor.PRIMARY
                                })) ??
                            accessor.get(IWorkspaceContextService).getWorkspace().folders[0].uri;
                        const clipboardService = accessor.get(IClipboardService);
                        const dialogService = accessor.get(IDialogService);
                        const urlService = accessor.get(IOpenerService);
                        const progressService = accessor.get(IProgressService);
                        const selection =
                            accessor.get(ICodeEditorService).getActiveCodeEditor()?.getSelection() ?? undefined;

                        const result = await progressService.withProgress(
                            {
                                location: ProgressLocation.Window,
                                detail: localize('generating link', 'Generating link...')
                            },
                            async () => shareService.provideShare({ resourceUri, selection }, CancellationToken.None)
                        );

                        if (result) {
                            const uriText = result.toString();
                            const isResultText = typeof result === 'string';
                            await clipboardService.writeText(uriText);

                            dialogService
                                .prompt({
                                    type: Severity.Info,
                                    message: isResultText
                                        ? localize('shareTextSuccess', 'Copied text to clipboard!')
                                        : localize('shareSuccess', 'Copied link to clipboard!'),
                                    custom: {
                                        icon: Codicon.check,
                                        markdownDetails: [
                                            {
                                                markdown: new MarkdownString(
                                                    `<div aria-label='${uriText}'>${uriText}</div>`,
                                                    { supportHtml: true }
                                                ),
                                                classes: [
                                                    isResultText ? 'share-dialog-input-text' : 'share-dialog-input-link'
                                                ]
                                            }
                                        ]
                                    },
                                    cancelButton: localize('close', 'Close'),
                                    buttons: isResultText
                                        ? []
                                        : [
                                              {
                                                  label: localize('open link', 'Open Link'),
                                                  run: () => {
                                                      urlService
                                                          .open(result, { openExternal: true })
                                                          ?.catch(onUnexpectedError);
                                                  }
                                              }
                                          ]
                                })
                                ?.catch(onUnexpectedError);
                        }
                    }
                }
            )
        );

        const actions = this.shareService.getShareActions();
        for (const menuId of targetMenus) {
            for (const action of actions) {
                // todo@joyceerhl avoid duplicates
                this._disposables.add(MenuRegistry.appendMenuItem(menuId, action));
            }
        }
    }
}

registerSingleton(IShareService, ShareService, InstantiationType.Delayed);
registerWorkbenchContribution2(ShareWorkbenchContribution.ID, ShareWorkbenchContribution, WorkbenchPhase.Eventually);

Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerConfiguration({
    ...workbenchConfigurationNodeBase,
    properties: {
        'workbench.experimental.share.enabled': {
            type: 'boolean',
            default: false,
            tags: ['experimental'],
            markdownDescription: localize(
                'experimental.share.enabled',
                'Controls whether to render the Share action next to the command center when {0} is {1}.',
                '`#window.commandCenter#`',
                '`true`'
            ),
            restricted: false
        }
    }
});
