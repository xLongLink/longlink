/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as nls from '@vswork/core/nls.js';

import { ICodeEditor } from '@/vs/editor/browser/editorBrowser.js';
import { EditorAction, registerEditorAction, ServicesAccessor } from '@/vs/editor/browser/editorExtensions.js';
import { EditorContextKeys } from '@/vs/editor/common/editorContextKeys.js';
import { InsertFinalNewLineCommand } from '@/vs/editor/contrib/insertFinalNewLine/browser/insertFinalNewLineCommand.js';

export class InsertFinalNewLineAction extends EditorAction {
    public static readonly ID = 'editor.action.insertFinalNewLine';

    constructor() {
        super({
            id: InsertFinalNewLineAction.ID,
            label: nls.localize2('insertFinalNewLine', 'Insert Final New Line'),
            precondition: EditorContextKeys.writable
        });
    }

    public run(_accessor: ServicesAccessor, editor: ICodeEditor, _args: unknown): void {
        const selection = editor.getSelection();
        if (selection === null) {
            return;
        }

        const command = new InsertFinalNewLineCommand(selection);

        editor.pushUndoStop();
        editor.executeCommands(this.id, [command]);
        editor.pushUndoStop();
    }
}

registerEditorAction(InsertFinalNewLineAction);
