/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ExplorerView } from '@/ui/features/files/views/explorerView.js';
import { Codicon } from '@/vs/base/common/codicons.js';
import { onUnexpectedError } from '@/vs/base/common/errors.js';
import * as nls from '@/vs/nls.js';
import { Action2, MenuId, registerAction2 } from '@/vs/platform/actions/common/actions.js';
import { ICommandService } from '@/vs/platform/commands/common/commands.js';
import { ContextKeyExpr } from '@/vs/platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '@/vs/platform/instantiation/common/instantiation.js';
import { NEW_FILE_COMMAND_ID, NEW_FOLDER_COMMAND_ID } from '@/vs/workbench/contrib/files/browser/fileActions.js';
import { IExplorerService } from '@/vs/workbench/contrib/files/browser/files.js';
import {
    ExplorerFindProviderActive,
    ExplorerFolderContext,
    ExplorerResourceParentReadOnlyContext,
    ExplorerResourceWritableContext,
    VIEW_ID
} from '@/vs/workbench/contrib/files/common/files.js';
import { IViewsService } from '@/vs/workbench/services/views/common/viewsService.js';

const CanCreateContext = ContextKeyExpr.or(
    // Folder: can create unless readonly
    ContextKeyExpr.and(ExplorerFolderContext, ExplorerResourceWritableContext),
    // File: can create unless parent is readonly
    ContextKeyExpr.and(ExplorerFolderContext.toNegated(), ExplorerResourceParentReadOnlyContext.toNegated())
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'workbench.files.action.createFileFromExplorer',
                title: nls.localize('createNewFile', 'New File...'),
                f1: false,
                icon: Codicon.newFile,
                precondition: CanCreateContext,
                menu: {
                    id: MenuId.ViewTitle,
                    group: 'navigation',
                    when: ContextKeyExpr.equals('view', VIEW_ID),
                    order: 10
                }
            });
        }

        run(accessor: ServicesAccessor): void {
            const commandService = accessor.get(ICommandService);
            commandService.executeCommand(NEW_FILE_COMMAND_ID)?.catch(onUnexpectedError);
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'workbench.files.action.createFolderFromExplorer',
                title: nls.localize('createNewFolder', 'New Folder...'),
                f1: false,
                icon: Codicon.newFolder,
                precondition: CanCreateContext,
                menu: {
                    id: MenuId.ViewTitle,
                    group: 'navigation',
                    when: ContextKeyExpr.equals('view', VIEW_ID),
                    order: 20
                }
            });
        }

        run(accessor: ServicesAccessor): void {
            const commandService = accessor.get(ICommandService);
            commandService.executeCommand(NEW_FOLDER_COMMAND_ID)?.catch(onUnexpectedError);
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'workbench.files.action.refreshFilesExplorer',
                title: nls.localize2('refreshExplorer', 'Refresh Explorer'),
                f1: true,
                icon: Codicon.refresh,
                menu: {
                    id: MenuId.ViewTitle,
                    group: 'navigation',
                    when: ContextKeyExpr.equals('view', VIEW_ID),
                    order: 30
                },
                metadata: {
                    description: nls.localize2('refreshExplorerMetadata', 'Forces a refresh of the Explorer.')
                },
                precondition: ExplorerFindProviderActive.negate()
            });
        }

        async run(accessor: ServicesAccessor): Promise<void> {
            const viewsService = accessor.get(IViewsService);
            const explorerService = accessor.get(IExplorerService);
            await viewsService.openView(VIEW_ID);
            await explorerService.refresh();
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'workbench.files.action.collapseExplorerFolders',
                title: nls.localize2('collapseExplorerFolders', 'Collapse Folders in Explorer'),
                f1: true,
                icon: Codicon.collapseAll,
                menu: {
                    id: MenuId.ViewTitle,
                    group: 'navigation',
                    when: ContextKeyExpr.equals('view', VIEW_ID),
                    order: 40
                },
                metadata: {
                    description: nls.localize2('collapseExplorerFoldersMetadata', 'Folds all folders in the Explorer.')
                }
            });
        }

        run(accessor: ServicesAccessor) {
            const viewsService = accessor.get(IViewsService);
            const view = viewsService.getViewWithId(VIEW_ID);
            if (view !== null) {
                const explorerView = view as ExplorerView;
                explorerView.collapseAll();
            }
        }
    }
);
