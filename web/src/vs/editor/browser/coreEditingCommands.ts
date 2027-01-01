/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';

import { EditorOption } from '@/vs/editor/common/config/editorOptions.js';
import { DeleteOperations } from '@/vs/editor/common/cursor/cursorDeleteOperations.js';
import { EnterOperation } from '@/vs/editor/common/cursor/cursorTypeEditOperations.js';
import { TypeOperations } from '@/vs/editor/common/cursor/cursorTypeOperations.js';
import { EditOperationType } from '@/vs/editor/common/cursorCommon.js';
import { EditorContextKeys } from '@/vs/editor/common/editorContextKeys.js';
import { IViewModel } from '@/vs/editor/common/viewModel.js';
import { CORE_WEIGHT, EditorOrNativeTextInputCommand } from '@/vs/editor/browser/coreCommandBase.js';
import { ICodeEditor } from '@/vs/editor/browser/editorBrowser.js';
import { EditorCommand, RedoCommand, registerEditorCommand, UndoCommand } from '@/vs/editor/browser/editorExtensions.js';
export abstract class CoreEditingCommand extends EditorCommand {
    public runEditorCommand(accessor: ServicesAccessor, editor: ICodeEditor, args: unknown): void {
        const viewModel = editor._getViewModel();
        if (!viewModel) {
            // the editor has no view => has no cursors
            return;
        }
        this.runCoreEditingCommand(editor, viewModel, args || {});
    }

    public abstract runCoreEditingCommand(editor: ICodeEditor, viewModel: IViewModel, args: unknown): void;
}

export const LineBreakInsert: EditorCommand = registerEditorCommand(
    new (class extends CoreEditingCommand {
        constructor() {
            super({
                id: 'lineBreakInsert',
                precondition: EditorContextKeys.writable,
                kbOpts: {
                    weight: CORE_WEIGHT,
                    kbExpr: EditorContextKeys.textInputFocus,
                    primary: 0,
                    mac: { primary: KeyMod.WinCtrl | KeyCode.KeyO }
                }
            });
        }

        public runCoreEditingCommand(editor: ICodeEditor, viewModel: IViewModel, _args: unknown): void {
            editor.pushUndoStop();
            editor.executeCommands(
                this.id,
                EnterOperation.lineBreakInsert(
                    viewModel.cursorConfig,
                    viewModel.model,
                    viewModel.getCursorStates().map((s) => s.modelState.selection)
                )
            );
        }
    })()
);

export const Outdent: EditorCommand = registerEditorCommand(
    new (class extends CoreEditingCommand {
        constructor() {
            super({
                id: 'outdent',
                precondition: EditorContextKeys.writable,
                kbOpts: {
                    weight: CORE_WEIGHT,
                    kbExpr: ContextKeyExpr.and(
                        EditorContextKeys.editorTextFocus,
                        EditorContextKeys.tabDoesNotMoveFocus
                    ),
                    primary: KeyMod.Shift | KeyCode.Tab
                }
            });
        }

        public runCoreEditingCommand(editor: ICodeEditor, viewModel: IViewModel, _args: unknown): void {
            editor.pushUndoStop();
            editor.executeCommands(
                this.id,
                TypeOperations.outdent(
                    viewModel.cursorConfig,
                    viewModel.model,
                    viewModel.getCursorStates().map((s) => s.modelState.selection)
                )
            );
            editor.pushUndoStop();
        }
    })()
);

export const Tab: EditorCommand = registerEditorCommand(
    new (class extends CoreEditingCommand {
        constructor() {
            super({
                id: 'tab',
                precondition: EditorContextKeys.writable,
                kbOpts: {
                    weight: CORE_WEIGHT,
                    kbExpr: ContextKeyExpr.and(
                        EditorContextKeys.editorTextFocus,
                        EditorContextKeys.tabDoesNotMoveFocus
                    ),
                    primary: KeyCode.Tab
                }
            });
        }

        public runCoreEditingCommand(editor: ICodeEditor, viewModel: IViewModel, _args: unknown): void {
            editor.pushUndoStop();
            editor.executeCommands(
                this.id,
                TypeOperations.tab(
                    viewModel.cursorConfig,
                    viewModel.model,
                    viewModel.getCursorStates().map((s) => s.modelState.selection)
                )
            );
            editor.pushUndoStop();
        }
    })()
);

export const DeleteLeft: EditorCommand = registerEditorCommand(
    new (class extends CoreEditingCommand {
        constructor() {
            super({
                id: 'deleteLeft',
                precondition: undefined,
                kbOpts: {
                    weight: CORE_WEIGHT,
                    kbExpr: EditorContextKeys.textInputFocus,
                    primary: KeyCode.Backspace,
                    secondary: [KeyMod.Shift | KeyCode.Backspace],
                    mac: {
                        primary: KeyCode.Backspace,
                        secondary: [
                            KeyMod.Shift | KeyCode.Backspace,
                            KeyMod.WinCtrl | KeyCode.KeyH,
                            KeyMod.WinCtrl | KeyCode.Backspace
                        ]
                    }
                }
            });
        }

        public runCoreEditingCommand(editor: ICodeEditor, viewModel: IViewModel, _args: unknown): void {
            const [shouldPushStackElementBefore, commands] = DeleteOperations.deleteLeft(
                viewModel.getPrevEditOperationType(),
                viewModel.cursorConfig,
                viewModel.model,
                viewModel.getCursorStates().map((s) => s.modelState.selection),
                viewModel.getCursorAutoClosedCharacters()
            );
            if (shouldPushStackElementBefore) {
                editor.pushUndoStop();
            }
            editor.executeCommands(this.id, commands);
            viewModel.setPrevEditOperationType(EditOperationType.DeletingLeft);
        }
    })()
);

export const DeleteRight: EditorCommand = registerEditorCommand(
    new (class extends CoreEditingCommand {
        constructor() {
            super({
                id: 'deleteRight',
                precondition: undefined,
                kbOpts: {
                    weight: CORE_WEIGHT,
                    kbExpr: EditorContextKeys.textInputFocus,
                    primary: KeyCode.Delete,
                    mac: {
                        primary: KeyCode.Delete,
                        secondary: [KeyMod.WinCtrl | KeyCode.KeyD, KeyMod.WinCtrl | KeyCode.Delete]
                    }
                }
            });
        }

        public runCoreEditingCommand(editor: ICodeEditor, viewModel: IViewModel, _args: unknown): void {
            const [shouldPushStackElementBefore, commands] = DeleteOperations.deleteRight(
                viewModel.getPrevEditOperationType(),
                viewModel.cursorConfig,
                viewModel.model,
                viewModel.getCursorStates().map((s) => s.modelState.selection)
            );
            if (shouldPushStackElementBefore) {
                editor.pushUndoStop();
            }
            editor.executeCommands(this.id, commands);
            viewModel.setPrevEditOperationType(EditOperationType.DeletingRight);
        }
    })()
);

export const Undo = new (class extends EditorOrNativeTextInputCommand {
    constructor() {
        super(UndoCommand);
    }
    public runDOMCommand(activeElement: Element): void {
        activeElement.ownerDocument.execCommand('undo');
    }
    public runEditorCommand(accessor: ServicesAccessor, editor: ICodeEditor, _args: unknown): void | Promise<void> {
        if (!editor.hasModel() || editor.getOption(EditorOption.readOnly) === true) {
            return;
        }
        return editor.getModel().undo();
    }
})();

export const Redo = new (class extends EditorOrNativeTextInputCommand {
    constructor() {
        super(RedoCommand);
    }
    public runDOMCommand(activeElement: Element): void {
        activeElement.ownerDocument.execCommand('redo');
    }
    public runEditorCommand(accessor: ServicesAccessor, editor: ICodeEditor, _args: unknown): void | Promise<void> {
        if (!editor.hasModel() || editor.getOption(EditorOption.readOnly) === true) {
            return;
        }
        return editor.getModel().redo();
    }
})();
