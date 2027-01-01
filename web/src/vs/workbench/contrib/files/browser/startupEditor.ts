/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getActiveElement } from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { coalesce } from '@vswork/core/common/arrays.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { joinPath } from '@vswork/core/common/resources.js';
import { localize } from '@vswork/core/nls.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { AuxiliaryBarMaximizedContext } from '@/vs/workbench/common/contextkeys.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { IWorkbenchLayoutService, Parts } from '@/vs/workbench/services/layout/browser/layoutService.js';
import { ILifecycleService, StartupKind } from '@/vs/workbench/services/lifecycle/common/lifecycle.js';
import { TerminalCommandId } from '@/vs/workbench/contrib/terminal/common/terminal.js';

class StartupEditor {
    constructor(
        @IConfigurationService configuration: IConfigurationService,
        @IEditorService editors: IEditorService,
        @IFileService files: IFileService,
        @IWorkspaceContextService workspace: IWorkspaceContextService,
        @ILifecycleService lifecycle: ILifecycleService,
        @IWorkbenchLayoutService layout: IWorkbenchLayoutService,
        @ICommandService commands: ICommandService,
        @IWorkbenchEnvironmentService environment: IWorkbenchEnvironmentService,
        @INotificationService notifications: INotificationService,
        @IContextKeyService context: IContextKeyService
    ) {
        if (
            environment.skipWelcome ||
            lifecycle.startupKind === StartupKind.ReloadedWindow ||
            AuxiliaryBarMaximizedContext.getValue(context) ||
            (editors.activeEditor && !layout.openedDefaultEditors)
        ) {
            return;
        }

        const startup = configuration.getValue<string>('workbench.startupEditor');
        if (startup === 'terminal') {
            commands.executeCommand(TerminalCommandId.CreateTerminalEditor).catch(onUnexpectedError);
        } else if (startup === 'readme') {
            this.openReadmes(workspace, files, editors, layout, commands, notifications).catch(onUnexpectedError);
        }
    }

    private async openReadmes(
        workspace: IWorkspaceContextService,
        files: IFileService,
        editors: IEditorService,
        layout: IWorkbenchLayoutService,
        commands: ICommandService,
        notifications: INotificationService
    ) {
        const readmes = coalesce(
            await Promise.all(
                workspace.getWorkspace().folders.map(async ({ uri }) => {
                    const folder = await files.resolve(uri).catch(onUnexpectedError);
                    const names = folder?.children?.map((child) => child.name).sort() ?? [];
                    const name =
                        names.find((name) => /^readme\.md$/i.test(name)) ?? names.find((name) => /^readme/i.test(name));
                    return name ? joinPath(uri, name) : undefined;
                })
            )
        );
        if (editors.activeEditor || !readmes.length) {
            return;
        }
        const markdown = readmes.filter((uri) => /\.md$/i.test(uri.path));
        const active = getActiveElement();
        const preserveFocus = !!active && active !== mainWindow.document.body && !layout.hasFocus(Parts.EDITOR_PART);
        if (markdown.length) {
            commands.executeCommand('markdown.showPreview', null, markdown, { locked: true }).catch((error) => {
                notifications.error(
                    localize(
                        'startupPage.markdownPreviewError',
                        'Could not open markdown preview: {0}.\n\nPlease make sure the markdown extension is enabled.',
                        error instanceof Error ? error.message : String(error)
                    )
                );
            });
        }
        await editors.openEditors(
            readmes
                .filter((uri) => !/\.md$/i.test(uri.path))
                .map((resource) => ({ resource, options: { preserveFocus } }))
        );
    }
}

registerWorkbenchContribution2('workbench.contrib.startupEditor', StartupEditor, WorkbenchPhase.AfterRestored);
