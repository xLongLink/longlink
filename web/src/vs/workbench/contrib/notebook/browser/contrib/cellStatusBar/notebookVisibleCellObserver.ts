/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { diffSets } from '@vswork/core/common/collections.js';
import { Emitter } from '@vswork/core/common/event.js';
import { Disposable, DisposableStore } from '@vswork/core/common/lifecycle.js';
import { isDefined } from '@vswork/core/common/types.js';

import { cellRangesToIndexes } from '@/vs/workbench/contrib/notebook/common/notebookRange.js';
import { ICellViewModel, INotebookEditor } from '@/vs/workbench/contrib/notebook/browser/notebookBrowser.js';

export interface ICellVisibilityChangeEvent {
    added: ICellViewModel[];
    removed: ICellViewModel[];
}

export class NotebookVisibleCellObserver extends Disposable {
    private readonly _onDidChangeVisibleCells = this._register(new Emitter<ICellVisibilityChangeEvent>());
    readonly onDidChangeVisibleCells = this._onDidChangeVisibleCells.event;

    private readonly _viewModelDisposables = this._register(new DisposableStore());

    private _visibleCells: ICellViewModel[] = [];

    get visibleCells(): ICellViewModel[] {
        return this._visibleCells;
    }

    constructor(private readonly _notebookEditor: INotebookEditor) {
        super();

        this._register(this._notebookEditor.onDidChangeVisibleRanges(this._updateVisibleCells.bind(this)));
        this._register(this._notebookEditor.onDidChangeModel(this._onModelChange.bind(this)));
        this._updateVisibleCells();
    }

    private _onModelChange() {
        this._viewModelDisposables.clear();
        if (this._notebookEditor.hasModel()) {
            this._viewModelDisposables.add(this._notebookEditor.onDidChangeViewCells(() => this.updateEverything()));
        }

        this.updateEverything();
    }

    protected updateEverything(): void {
        this._onDidChangeVisibleCells.fire({ added: [], removed: Array.from(this._visibleCells) });
        this._visibleCells = [];
        this._updateVisibleCells();
    }

    private _updateVisibleCells(): void {
        if (!this._notebookEditor.hasModel()) {
            return;
        }

        const newVisibleCells = cellRangesToIndexes(this._notebookEditor.visibleRanges)
            .map((index) => this._notebookEditor.cellAt(index))
            .filter(isDefined);
        const newVisibleHandles = new Set(newVisibleCells.map((cell) => cell.handle));
        const oldVisibleHandles = new Set(this._visibleCells.map((cell) => cell.handle));
        const diff = diffSets(oldVisibleHandles, newVisibleHandles);

        const added = diff.added.map((handle) => this._notebookEditor.getCellByHandle(handle)).filter(isDefined);
        const removed = diff.removed.map((handle) => this._notebookEditor.getCellByHandle(handle)).filter(isDefined);

        this._visibleCells = newVisibleCells;
        this._onDidChangeVisibleCells.fire({ added, removed });
    }
}
