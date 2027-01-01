/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getActiveElement, isEditableElement } from '@vswork/core/browser/dom.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';

import { IViewModel } from '@/vs/editor/common/viewModel.js';
import { ICodeEditor } from '@/vs/editor/browser/editorBrowser.js';
import { EditorCommand, MultiCommand } from '@/vs/editor/browser/editorExtensions.js';
import { ICodeEditorService } from '@/vs/editor/browser/services/codeEditorService.js';

export const CORE_WEIGHT = KeybindingWeight.EditorCore;

export abstract class CoreEditorCommand<T> extends EditorCommand {
    public runEditorCommand(accessor: ServicesAccessor, editor: ICodeEditor, args?: Partial<T> | null): void {
        const viewModel = editor._getViewModel();
        if (!viewModel) {
            // the editor has no view => has no cursors
            return;
        }
        this.runCoreEditorCommand(viewModel, args || {});
    }

    public abstract runCoreEditorCommand(viewModel: IViewModel, args: Partial<T>): void;
}

export abstract class EditorOrNativeTextInputCommand {
    constructor(target: MultiCommand) {
        // 1. handle case when focus is in editor.
        target.addImplementation(10000, 'code-editor', (accessor: ServicesAccessor, args: unknown) => {
            // Only if editor text focus (i.e. not if editor has widget focus).
            const focusedEditor = accessor.get(ICodeEditorService).getFocusedCodeEditor();
            if (focusedEditor && focusedEditor.hasTextFocus()) {
                return this._runEditorCommand(accessor, focusedEditor, args);
            }
            return false;
        });

        // 2. handle case when focus is in some other `input` / `textarea`.
        target.addImplementation(1000, 'generic-dom-input-textarea', (_accessor: ServicesAccessor, _args: unknown) => {
            // Only if focused on an element that allows for entering text
            const activeElement = getActiveElement();
            if (activeElement && isEditableElement(activeElement)) {
                this.runDOMCommand(activeElement);
                return true;
            }
            return false;
        });

        // 3. (default) handle case when focus is somewhere else.
        target.addImplementation(0, 'generic-dom', (accessor: ServicesAccessor, args: unknown) => {
            // Redirecting to active editor
            const activeEditor = accessor.get(ICodeEditorService).getActiveCodeEditor();
            if (activeEditor) {
                activeEditor.focus();
                return this._runEditorCommand(accessor, activeEditor, args);
            }
            return false;
        });
    }

    public _runEditorCommand(
        accessor: ServicesAccessor | null,
        editor: ICodeEditor,
        args: unknown
    ): boolean | Promise<void> {
        const result = this.runEditorCommand(accessor, editor, args);
        if (result) {
            return result;
        }
        return true;
    }

    public abstract runDOMCommand(activeElement: Element): void;
    public abstract runEditorCommand(
        accessor: ServicesAccessor | null,
        editor: ICodeEditor,
        args: unknown
    ): void | Promise<void>;
}

export const enum NavigationCommandRevealType {
    /**
     * Do regular revealing.
     */
    Regular = 0,
    /**
     * Do only minimal revealing.
     */
    Minimal = 1,
    /**
     * Do not reveal the position.
     */
    None = 2
}
