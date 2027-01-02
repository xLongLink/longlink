/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getActiveElement } from '@/base/browser/dom.js';
import { mainWindow } from '@/base/browser/window.js';
import { coalesce } from '@/base/common/arrays.js';
import { onUnexpectedError } from '@/base/common/errors.js';
import { joinPath } from '@/base/common/resources.js';
import { localize } from '@/nls.js';
import { ICommandService } from '@/platform/commands/common/commands.js';
import { IConfigurationService } from '@/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@/platform/contextkey/common/contextkey.js';
import { IFileService } from '@/platform/files/common/files.js';
import { INotificationService } from '@/platform/notification/common/notification.js';
import { IWorkspaceContextService } from '@/platform/workspace/common/workspace.js';

import { AuxiliaryBarMaximizedContext } from '@/workbench/common/contextkeys.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '@/workbench/common/contributions.js';
import { IEditorService } from '@/workbench/services/editor/common/editorService.js';
import { IWorkbenchEnvironmentService } from '@/workbench/services/environment/common/environmentService.js';
import { IWorkbenchLayoutService, Parts } from '@/workbench/services/layout/browser/layoutService.js';
import { ILifecycleService, StartupKind } from '@/workbench/services/lifecycle/common/lifecycle.js';
import { TerminalCommandId } from '@/workbench/contrib/terminal/common/terminal.js';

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
