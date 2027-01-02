/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@/base/common/errors.js';
import { Disposable } from '@/base/common/lifecycle.js';
import { RedoCommand, UndoCommand } from '@/editor/browser/editorExtensions.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/workbench/common/contributions.js';
import { IEditorService } from '@/workbench/services/editor/common/editorService.js';
import { CellKind } from '@/workbench/contrib/notebook/common/notebookCommon.js';
import { CellEditState, getNotebookEditorFromEditorPane } from '@/workbench/contrib/notebook/browser/notebookBrowser.js';
import { NotebookViewModel } from '@/workbench/contrib/notebook/browser/viewModel/notebookViewModelImpl.js';

class NotebookUndoRedoContribution extends Disposable {
    static readonly ID = 'workbench.contrib.notebookUndoRedo';

    constructor(@IEditorService private readonly _editorService: IEditorService) {
        super();

        const PRIORITY = 105;
        this._register(
            UndoCommand.addImplementation(PRIORITY, 'notebook-undo-redo', () => {
                const editor = getNotebookEditorFromEditorPane(this._editorService.activeEditorPane);
                const viewModel = editor?.getViewModel() as NotebookViewModel | undefined;
                if (editor && editor.hasEditorFocus() && editor.hasModel() && viewModel) {
                    return viewModel.undo().then((cellResources) => {
                        if (cellResources?.length) {
                            for (let i = 0; i < editor.getLength(); i++) {
                                const cell = editor.cellAt(i);
                                if (
                                    cell.cellKind === CellKind.Markup &&
                                    cellResources.find((resource) => resource.fragment === cell.model.uri.fragment)
                                ) {
                                    cell.updateEditState(CellEditState.Editing, 'undo');
                                }
                            }

                            editor
                                ?.setOptions({ cellOptions: { resource: cellResources[0] }, preserveFocus: true })
                                ?.catch(onUnexpectedError);
                        }
                    });
                }

                return false;
            })
        );

        this._register(
            RedoCommand.addImplementation(PRIORITY, 'notebook-undo-redo', () => {
                const editor = getNotebookEditorFromEditorPane(this._editorService.activeEditorPane);
                const viewModel = editor?.getViewModel() as NotebookViewModel | undefined;

                if (editor && editor.hasEditorFocus() && editor.hasModel() && viewModel) {
                    return viewModel.redo().then((cellResources) => {
                        if (cellResources?.length) {
                            for (let i = 0; i < editor.getLength(); i++) {
                                const cell = editor.cellAt(i);
                                if (
                                    cell.cellKind === CellKind.Markup &&
                                    cellResources.find((resource) => resource.fragment === cell.model.uri.fragment)
                                ) {
                                    cell.updateEditState(CellEditState.Editing, 'redo');
                                }
                            }

                            editor
                                ?.setOptions({ cellOptions: { resource: cellResources[0] }, preserveFocus: true })
                                ?.catch(onUnexpectedError);
                        }
                    });
                }

                return false;
            })
        );
    }
}

registerWorkbenchContribution2(
    NotebookUndoRedoContribution.ID,
    NotebookUndoRedoContribution,
    WorkbenchPhase.BlockRestore
);
