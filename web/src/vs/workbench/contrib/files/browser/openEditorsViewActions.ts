/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { OpenEditorsView } from '@/ui/features/files/views/openEditorsView.js';
import { Codicon } from '@/vs/base/common/codicons.js';
import { KeyCode, KeyMod } from '@/vs/base/common/keyCodes.js';
import * as nls from '@/vs/nls.js';
import { Action2, MenuId, MenuRegistry, registerAction2 } from '@/vs/platform/actions/common/actions.js';
import { ICommandService } from '@/vs/platform/commands/common/commands.js';
import { ContextKeyExpr } from '@/vs/platform/contextkey/common/contextkey.js';
import { IInstantiationService, ServicesAccessor } from '@/vs/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@/vs/platform/keybinding/common/keybindingsRegistry.js';
import { CloseAllEditorsAction } from '@/vs/workbench/browser/parts/editor/editorActions.js';
import { MultipleEditorGroupsContext } from '@/vs/workbench/common/contextkeys.js';
import {
    NEW_UNTITLED_FILE_COMMAND_ID,
    SAVE_ALL_COMMAND_ID,
    SAVE_ALL_LABEL
} from '@/vs/workbench/contrib/files/browser/fileConstants.js';
import { GroupOrientation, IEditorGroupsService } from '@/vs/workbench/services/editor/common/editorGroupsService.js';

const toggleEditorGroupLayoutId = 'workbench.action.toggleEditorGroupLayout';
registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'workbench.action.toggleEditorGroupLayout',
                title: nls.localize2('flipLayout', 'Toggle Vertical/Horizontal Editor Layout'),
                f1: true,
                keybinding: {
                    primary: KeyMod.Shift | KeyMod.Alt | KeyCode.Digit0,
                    mac: { primary: KeyMod.CtrlCmd | KeyMod.Alt | KeyCode.Digit0 },
                    weight: KeybindingWeight.WorkbenchContrib
                },
                icon: Codicon.editorLayout,
                menu: {
                    id: MenuId.ViewTitle,
                    group: 'navigation',
                    when: ContextKeyExpr.and(
                        ContextKeyExpr.equals('view', OpenEditorsView.ID),
                        MultipleEditorGroupsContext
                    ),
                    order: 10
                }
            });
        }

        run(accessor: ServicesAccessor): Promise<void> {
            const editorGroupService = accessor.get(IEditorGroupsService);
            const newOrientation =
                editorGroupService.orientation === GroupOrientation.VERTICAL
                    ? GroupOrientation.HORIZONTAL
                    : GroupOrientation.VERTICAL;
            editorGroupService.setGroupOrientation(newOrientation);
            editorGroupService.activeGroup.focus();
            return Promise.resolve();
        }
    }
);

MenuRegistry.appendMenuItem(MenuId.MenubarLayoutMenu, {
    group: '5_flip',
    command: {
        id: toggleEditorGroupLayoutId,
        title: {
            ...nls.localize2('miToggleEditorLayoutWithoutMnemonic', 'Flip Layout'),
            mnemonicTitle: nls.localize(
                { key: 'miToggleEditorLayout', comment: ['&& denotes a mnemonic'] },
                'Flip &&Layout'
            )
        }
    },
    order: 1
});

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'workbench.action.files.saveAll',
                title: SAVE_ALL_LABEL,
                f1: true,
                icon: Codicon.saveAll,
                menu: {
                    id: MenuId.ViewTitle,
                    group: 'navigation',
                    when: ContextKeyExpr.equals('view', OpenEditorsView.ID),
                    order: 20
                }
            });
        }

        async run(accessor: ServicesAccessor): Promise<void> {
            const commandService = accessor.get(ICommandService);
            await commandService.executeCommand(SAVE_ALL_COMMAND_ID);
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'openEditors.closeAll',
                title: CloseAllEditorsAction.LABEL,
                f1: false,
                icon: Codicon.closeAll,
                menu: {
                    id: MenuId.ViewTitle,
                    group: 'navigation',
                    when: ContextKeyExpr.equals('view', OpenEditorsView.ID),
                    order: 30
                }
            });
        }

        async run(accessor: ServicesAccessor): Promise<void> {
            const instantiationService = accessor.get(IInstantiationService);

            const closeAll = new CloseAllEditorsAction();
            await instantiationService.invokeFunction((accessor) => closeAll.run(accessor));
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'openEditors.newUntitledFile',
                title: nls.localize2('newUntitledFile', 'New Untitled Text File'),
                f1: false,
                icon: Codicon.newFile,
                menu: {
                    id: MenuId.ViewTitle,
                    group: 'navigation',
                    when: ContextKeyExpr.equals('view', OpenEditorsView.ID),
                    order: 5
                }
            });
        }

        async run(accessor: ServicesAccessor): Promise<void> {
            const commandService = accessor.get(ICommandService);
            await commandService.executeCommand(NEW_UNTITLED_FILE_COMMAND_ID);
        }
    }
);
