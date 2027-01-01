/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { illegalArgument, onUnexpectedError } from '@vswork/core/common/errors.js';
import * as vscode from 'vscode';

import { MainThreadNotebookEditorsShape } from '@/vs/workbench/api/common/extHost.protocol.js';
import { ExtHostNotebookDocument } from '@/vs/workbench/api/common/extHostNotebookDocument.js';
import * as extHostConverter from '@/vs/workbench/api/common/extHostTypeConverters.js';
import * as extHostTypes from '@/vs/workbench/api/common/extHostTypes.js';
import { NotebookRange } from '@/vs/workbench/api/common/extHostTypes.js';

export class ExtHostNotebookEditor {
    public static readonly apiEditorsToExtHost = new WeakMap<vscode.NotebookEditor, ExtHostNotebookEditor>();

    private _visible: boolean = false;

    private _editor?: vscode.NotebookEditor;

    constructor(
        readonly id: string,
        private readonly _proxy: MainThreadNotebookEditorsShape,
        readonly notebookData: ExtHostNotebookDocument,
        private _visibleRanges: vscode.NotebookRange[],
        private _selections: vscode.NotebookRange[],
        private _viewColumn: vscode.ViewColumn | undefined,
        private readonly viewType: string
    ) {}

    get apiEditor(): vscode.NotebookEditor {
        if (!this._editor) {
            const createEditor = (owner: this): vscode.NotebookEditor => ({
                get notebook() {
                    return owner.notebookData.apiNotebook;
                },
                get selection() {
                    return owner._selections[0];
                },
                set selection(selection: vscode.NotebookRange) {
                    this.selections = [selection];
                },
                get selections() {
                    return owner._selections;
                },
                set selections(value: vscode.NotebookRange[]) {
                    if (!Array.isArray(value) || !value.every(extHostTypes.NotebookRange.isNotebookRange)) {
                        throw illegalArgument('selections');
                    }
                    owner._selections = value.length === 0 ? [new NotebookRange(0, 0)] : value;
                    owner._trySetSelections(owner._selections);
                },
                get visibleRanges() {
                    return owner._visibleRanges;
                },
                revealRange(range, revealType) {
                    owner._proxy
                        .$tryRevealRange(
                            owner.id,
                            extHostConverter.NotebookRange.from(range),
                            revealType ?? extHostTypes.NotebookEditorRevealType.Default
                        )
                        ?.catch(onUnexpectedError);
                },
                get viewColumn() {
                    return owner._viewColumn;
                },
                get replOptions() {
                    if (owner.viewType === 'repl') {
                        return { appendIndex: this.notebook.cellCount - 1 };
                    }
                    return undefined;
                },
                [Symbol.for('debug.description')]() {
                    return `NotebookEditor(${this.notebook.uri.toString()})`;
                }
            });
            this._editor = createEditor(this);

            ExtHostNotebookEditor.apiEditorsToExtHost.set(this._editor, this);
        }
        return this._editor;
    }

    get visible(): boolean {
        return this._visible;
    }

    _acceptVisibility(value: boolean) {
        this._visible = value;
    }

    _acceptVisibleRanges(value: vscode.NotebookRange[]): void {
        this._visibleRanges = value;
    }

    _acceptSelections(selections: vscode.NotebookRange[]): void {
        this._selections = selections;
    }

    private _trySetSelections(value: vscode.NotebookRange[]): void {
        this._proxy.$trySetSelections(this.id, value.map(extHostConverter.NotebookRange.from));
    }

    _acceptViewColumn(value: vscode.ViewColumn | undefined) {
        this._viewColumn = value;
    }
}
