/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCode, KeyMod } from '@/base/common/keyCodes.js';
import * as nls from '@/nls.js';
import { KeybindingWeight } from '@/platform/keybinding/common/keybindingsRegistry.js';

import { ICodeEditor } from '@/editor/browser/editorBrowser.js';
import { EditorAction, registerEditorAction, ServicesAccessor } from '@/editor/browser/editorExtensions.js';
import { CursorMoveCommands } from '@/editor/common/cursor/cursorMoveCommands.js';
import { CursorChangeReason } from '@/editor/common/cursorEvents.js';
import { EditorContextKeys } from '@/editor/common/editorContextKeys.js';

interface ExpandLinesSelectionArgs {
    source?: string;
}

export class ExpandLineSelectionAction extends EditorAction {
    constructor() {
        super({
            id: 'expandLineSelection',
            label: nls.localize2('expandLineSelection', 'Expand Line Selection'),
            precondition: undefined,
            kbOpts: {
                weight: KeybindingWeight.EditorCore,
                kbExpr: EditorContextKeys.textInputFocus,
                primary: KeyMod.CtrlCmd | KeyCode.KeyL
            }
        });
    }

    public run(_accessor: ServicesAccessor, editor: ICodeEditor, args: ExpandLinesSelectionArgs): void {
        args = args || {};
        if (!editor.hasModel()) {
            return;
        }
        const viewModel = editor._getViewModel();
        viewModel.model.pushStackElement();
        viewModel.setCursorStates(
            args.source,
            CursorChangeReason.Explicit,
            CursorMoveCommands.expandLineSelection(viewModel, viewModel.getCursorStates())
        );
        viewModel.revealAllCursors(args.source, true);
    }
}

registerEditorAction(ExpandLineSelectionAction);
