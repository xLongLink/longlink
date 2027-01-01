/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DOM from '@vswork/core/browser/dom.js';
import { DeferredPromise } from '@vswork/core/common/async.js';
import { Disposable, IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';

import { INotebookLoggingService } from '@/vs/workbench/contrib/notebook/common/notebookLoggingService.js';
import { ICellViewModel } from '@/vs/workbench/contrib/notebook/browser/notebookBrowser.js';
import { NotebookEditorWidget } from '@/vs/workbench/contrib/notebook/browser/notebookEditorWidget.js';
import { INotebookCellList } from '@/vs/workbench/contrib/notebook/browser/view/notebookRenderingCommon.js';

export class NotebookCellLayoutManager extends Disposable {
    private _pendingLayouts: WeakMap<ICellViewModel, IDisposable> | null = new WeakMap<ICellViewModel, IDisposable>();
    private _layoutDisposables: Set<IDisposable> = new Set<IDisposable>();
    private readonly _layoutStack: string[] = [];
    private _isDisposed = false;
    constructor(
        private notebookWidget: NotebookEditorWidget,
        private _list: INotebookCellList,
        private loggingService: INotebookLoggingService
    ) {
        super();
    }

    private checkStackDepth() {
        if (this._layoutStack.length > 30) {
            const layoutTrace = this._layoutStack.join(' -> ');
            throw new Error('NotebookCellLayoutManager: layout stack is too deep: ' + layoutTrace);
        }
    }

    async layoutNotebookCell(cell: ICellViewModel, height: number): Promise<void> {
        const layoutTag = `cell:${cell.handle}, height:${height}`;
        this.loggingService.debug('cell layout', layoutTag);
        const viewIndex = this._list.getViewIndex(cell);
        if (viewIndex === undefined) {
            // the cell is hidden
            return;
        }

        if (this._pendingLayouts?.has(cell)) {
            const oldPendingLayout = this._pendingLayouts.get(cell)!;
            oldPendingLayout.dispose();
            this._layoutDisposables.delete(oldPendingLayout);
        }

        const deferred = new DeferredPromise<void>();
        const doLayout = () => {
            const pendingLayout = this._pendingLayouts?.get(cell);
            this._pendingLayouts?.delete(cell);

            this._layoutStack.push(layoutTag);
            try {
                if (this._isDisposed) {
                    return;
                }

                if (!this.notebookWidget.viewModel?.hasCell(cell)) {
                    // Cell removed in the meantime?
                    return;
                }

                if (this._list.getViewIndex(cell) === undefined) {
                    // Cell can be hidden
                    return;
                }

                if (this._list.elementHeight(cell) === height) {
                    return;
                }

                this.checkStackDepth();

                if (!this.notebookWidget.hasEditorFocus()) {
                    // Do not scroll inactive notebook
                    // https://github.com/microsoft/vscode/issues/145340
                    const cellIndex = this.notebookWidget.viewModel?.getCellIndex(cell);
                    const visibleRanges = this.notebookWidget.visibleRanges;
                    if (
                        cellIndex !== undefined &&
                        visibleRanges &&
                        visibleRanges.length &&
                        visibleRanges[0].start === cellIndex &&
                        // cell is partially visible
                        this._list.scrollTop > this.notebookWidget.getAbsoluteTopOfElement(cell)
                    ) {
                        return this._list.updateElementHeight2(
                            cell,
                            height,
                            Math.min(cellIndex + 1, this.notebookWidget.getLength() - 1)
                        );
                    }
                }

                this._list.updateElementHeight2(cell, height);
            } finally {
                this._layoutStack.pop();
                void deferred.complete(undefined);
                if (pendingLayout) {
                    pendingLayout.dispose();
                    this._layoutDisposables.delete(pendingLayout);
                }
            }
        };

        if (this._list.inRenderingTransaction) {
            const layoutDisposable = DOM.scheduleAtNextAnimationFrame(
                DOM.getWindow(this.notebookWidget.getDomNode()),
                doLayout
            );

            const disposable = toDisposable(() => {
                layoutDisposable.dispose();
                void deferred.complete(undefined);
            });
            this._pendingLayouts?.set(cell, disposable);
            this._layoutDisposables.add(disposable);
        } else {
            doLayout();
        }

        return deferred.p;
    }

    override dispose() {
        super.dispose();
        this._isDisposed = true;
        this._layoutDisposables.forEach((d) => d.dispose());
    }
}
