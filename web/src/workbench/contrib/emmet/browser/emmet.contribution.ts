/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCode } from '@/base/common/keyCodes.js';
import { EditorAction, registerEditorAction, ServicesAccessor } from '@/editor/browser/editorExtensions.js';
import { EditorContextKeys } from '@/editor/common/editorContextKeys.js';
import * as nls from '@/nls.js';
import { MenuId } from '@/platform/actions/common/actions.js';
import { ICommandService } from '@/platform/commands/common/commands.js';
import { ContextKeyExpr } from '@/platform/contextkey/common/contextkey.js';
import { KeybindingWeight } from '@/platform/keybinding/common/keybindingsRegistry.js';
import { IsSessionsWindowContext } from '@/workbench/common/contextkeys.js';

class ExpandAbbreviationAction extends EditorAction {
    constructor() {
        super({
            id: 'editor.emmet.action.expandAbbreviation',
            label: nls.localize2('expandAbbreviationAction', 'Emmet: Expand Abbreviation'),
            precondition: EditorContextKeys.writable,
            kbOpts: {
                primary: KeyCode.Tab,
                kbExpr: ContextKeyExpr.and(
                    EditorContextKeys.editorTextFocus,
                    EditorContextKeys.tabDoesNotMoveFocus,
                    ContextKeyExpr.has('config.emmet.triggerExpansionOnTab')
                ),
                weight: KeybindingWeight.EditorContrib
            },
            menuOpts: {
                menuId: MenuId.MenubarEditMenu,
                group: '5_insert',
                title: nls.localize(
                    { key: 'miEmmetExpandAbbreviation', comment: ['&& denotes a mnemonic'] },
                    'Emmet: E&&xpand Abbreviation'
                ),
                order: 3,
                when: IsSessionsWindowContext.negate()
            }
        });
    }

    override async run(accessor: ServicesAccessor): Promise<void> {
        await accessor.get(ICommandService).executeCommand('emmet.expandAbbreviation');
    }
}

registerEditorAction(ExpandAbbreviationAction);
