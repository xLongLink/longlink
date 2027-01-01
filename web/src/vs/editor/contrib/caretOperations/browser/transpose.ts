/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import * as nls from '@vswork/core/nls.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';

import { ICodeEditor } from '@/vs/editor/browser/editorBrowser.js';
import { EditorAction, registerEditorAction, ServicesAccessor } from '@/vs/editor/browser/editorExtensions.js';
import { ReplaceCommand } from '@/vs/editor/common/commands/replaceCommand.js';
import { Range } from '@/vs/editor/common/core/range.js';
import { MoveOperations } from '@/vs/editor/common/cursor/cursorMoveOperations.js';
import { ICommand } from '@/vs/editor/common/editorCommon.js';
import { EditorContextKeys } from '@/vs/editor/common/editorContextKeys.js';

class TransposeLettersAction extends EditorAction {
    constructor() {
        super({
            id: 'editor.action.transposeLetters',
            label: nls.localize2('transposeLetters.label', 'Transpose Letters'),
            precondition: EditorContextKeys.writable,
            kbOpts: {
                kbExpr: EditorContextKeys.textInputFocus,
                primary: 0,
                mac: { primary: KeyMod.WinCtrl | KeyCode.KeyT },
                weight: KeybindingWeight.EditorContrib
            }
        });
    }

    public run(accessor: ServicesAccessor, editor: ICodeEditor): void {
        if (!editor.hasModel()) {
            return;
        }

        const model = editor.getModel();
        const commands: ICommand[] = [];
        const selections = editor.getSelections();

        for (const selection of selections) {
            if (!selection.isEmpty()) {
                continue;
            }

            const lineNumber = selection.startLineNumber;
            const column = selection.startColumn;

            const lastColumn = model.getLineMaxColumn(lineNumber);

            if (lineNumber === 1 && (column === 1 || (column === 2 && lastColumn === 2))) {
                // at beginning of file, nothing to do
                continue;
            }

            // handle special case: when at end of line, transpose left two chars
            // otherwise, transpose left and right chars
            const endPosition =
                column === lastColumn
                    ? selection.getPosition()
                    : MoveOperations.rightPosition(
                          model,
                          selection.getPosition().lineNumber,
                          selection.getPosition().column
                      );

            const middlePosition = MoveOperations.leftPosition(model, endPosition);
            const beginPosition = MoveOperations.leftPosition(model, middlePosition);

            const leftChar = model.getValueInRange(Range.fromPositions(beginPosition, middlePosition));
            const rightChar = model.getValueInRange(Range.fromPositions(middlePosition, endPosition));

            const replaceRange = Range.fromPositions(beginPosition, endPosition);
            commands.push(new ReplaceCommand(replaceRange, rightChar + leftChar));
        }

        if (commands.length > 0) {
            editor.pushUndoStop();
            editor.executeCommands(this.id, commands);
            editor.pushUndoStop();
        }
    }
}

registerEditorAction(TransposeLettersAction);
