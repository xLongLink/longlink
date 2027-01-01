import { KeyCode } from '@vswork/core/common/keyCodes.js';
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import * as nls from '@vswork/core/nls.js';
import { registerEditorAction } from '@vswork/editor/browser/editorExtensions.js';
import { EditorContextKeys } from '@vswork/editor/common/editorContextKeys.js';
import { MenuId } from '@vswork/platform/actions/common/actions.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';

import { IsSessionsWindowContext } from '@/vs/workbench/common/contextkeys.js';
import { EmmetEditorAction } from '@/vs/workbench/contrib/emmet/browser/emmetActions.js';

class ExpandAbbreviationAction extends EmmetEditorAction {
    constructor() {
        super({
            id: 'editor.emmet.action.expandAbbreviation',
            label: nls.localize2('expandAbbreviationAction', 'Emmet: Expand Abbreviation'),
            precondition: EditorContextKeys.writable,
            actionName: 'expand_abbreviation',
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
}

registerEditorAction(ExpandAbbreviationAction);
