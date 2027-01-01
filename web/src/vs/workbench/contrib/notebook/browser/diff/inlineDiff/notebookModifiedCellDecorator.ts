/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';

import { overviewRulerModifiedForeground } from '@/vs/workbench/contrib/scm/common/quickDiff.js';
import { NotebookCellTextModel } from '@/vs/workbench/contrib/notebook/common/model/notebookCellTextModel.js';
import { INotebookEditor, NotebookOverviewRulerLane } from '@/vs/workbench/contrib/notebook/browser/notebookBrowser.js';
import { CellDiffInfo } from '@/vs/workbench/contrib/notebook/browser/diff/notebookDiffViewModel.js';

export class NotebookModifiedCellDecorator extends Disposable {
    private readonly decorators = this._register(new DisposableStore());
    constructor(private readonly notebookEditor: INotebookEditor) {
        super();
    }

    public apply(diffInfo: CellDiffInfo[]) {
        const model = this.notebookEditor.textModel;
        if (!model) {
            return;
        }

        const modifiedCells: NotebookCellTextModel[] = [];
        for (const diff of diffInfo) {
            if (diff.type === 'modified') {
                const cell = model.cells[diff.modifiedCellIndex];
                modifiedCells.push(cell);
            }
        }

        const ids = this.notebookEditor.deltaCellDecorations(
            [],
            modifiedCells.map((cell) => ({
                handle: cell.handle,
                options: {
                    overviewRuler: {
                        color: overviewRulerModifiedForeground,
                        modelRanges: [],
                        includeOutput: true,
                        position: NotebookOverviewRulerLane.Full
                    }
                }
            }))
        );

        this.clear();
        this.decorators.add(
            toDisposable(() => {
                if (!this.notebookEditor.isDisposed) {
                    this.notebookEditor.deltaCellDecorations(ids, []);
                }
            })
        );
    }
    public clear() {
        this.decorators.clear();
    }
}
