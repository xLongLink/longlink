/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DOM from '@vswork/core/browser/dom.js';
import { renderLabelWithIcons } from '@vswork/ui/base/iconLabel/iconLabels.js';
import { disposableTimeout } from '@vswork/core/common/async.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { clamp } from '@vswork/core/common/numbers.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { hasKey } from '@vswork/core/common/types.js';

import { NotebookCellInternalMetadata } from '@/vs/workbench/contrib/notebook/common/notebookCommon.js';
import { INotebookExecutionStateService } from '@/vs/workbench/contrib/notebook/common/notebookExecutionStateService.js';
import { ICellViewModel, INotebookEditorDelegate } from '@/vs/workbench/contrib/notebook/browser/notebookBrowser.js';
import { executingStateIcon } from '@/vs/workbench/contrib/notebook/browser/notebookIcons.js';
import { CellViewModelStateChangeEvent } from '@/vs/workbench/contrib/notebook/browser/notebookViewEvents.js';
import { CodeCellViewModel } from '@/vs/workbench/contrib/notebook/browser/viewModel/codeCellViewModel.js';
import { CellContentPart } from '@/vs/workbench/contrib/notebook/browser/view/cellPart.js';

const UPDATE_EXECUTION_ORDER_GRACE_PERIOD = 200;

export class CellExecutionPart extends CellContentPart {
    private readonly kernelDisposables = this._register(new DisposableStore());
    private readonly _executionOrderContent: HTMLElement;

    constructor(
        private readonly _notebookEditor: INotebookEditorDelegate,
        private readonly _executionOrderLabel: HTMLElement,
        @INotebookExecutionStateService
        private readonly _notebookExecutionStateService: INotebookExecutionStateService
    ) {
        super();

        // Add class to the outer container for styling
        this._executionOrderLabel.classList.add('cell-execution-order');

        // Create nested div for content
        this._executionOrderContent = DOM.append(this._executionOrderLabel, DOM.$('div'));

        // Add a method to watch for cell execution state changes
        this._register(
            this._notebookExecutionStateService.onDidChangeExecution((e) => {
                if (this.currentCell && hasKey(e, { affectsCell: true }) && e.affectsCell(this.currentCell.uri)) {
                    this._updatePosition();
                }
            })
        );

        this._register(
            this._notebookEditor.onDidChangeActiveKernel(() => {
                if (this.currentCell) {
                    this.kernelDisposables.clear();

                    if (this._notebookEditor.activeKernel) {
                        this.kernelDisposables.add(
                            this._notebookEditor.activeKernel.onDidChange(() => {
                                if (this.currentCell) {
                                    this.updateExecutionOrder(this.currentCell.internalMetadata);
                                }
                            })
                        );
                    }

                    this.updateExecutionOrder(this.currentCell.internalMetadata);
                }
            })
        );

        this._register(
            this._notebookEditor.onDidScroll(() => {
                this._updatePosition();
            })
        );
    }

    override didRenderCell(element: ICellViewModel): void {
        this.updateExecutionOrder(element.internalMetadata, true);
    }

    override updateState(element: ICellViewModel, e: CellViewModelStateChangeEvent): void {
        if (e.internalMetadataChanged) {
            this.updateExecutionOrder(element.internalMetadata);
        }
    }

    private updateExecutionOrder(internalMetadata: NotebookCellInternalMetadata, forceClear = false): void {
        if (
            this._notebookEditor.activeKernel?.implementsExecutionOrder ||
            (!this._notebookEditor.activeKernel && typeof internalMetadata.executionOrder === 'number')
        ) {
            // If the executionOrder was just cleared, and the cell is executing, wait just a bit before clearing the view to avoid flashing
            if (
                typeof internalMetadata.executionOrder !== 'number' &&
                !forceClear &&
                !!this._notebookExecutionStateService.getCellExecution(this.currentCell!.uri)
            ) {
                const renderingCell = this.currentCell;
                disposableTimeout(
                    () => {
                        if (this.currentCell === renderingCell) {
                            this.updateExecutionOrder(this.currentCell!.internalMetadata, true);
                            this._updatePosition();
                        }
                    },
                    UPDATE_EXECUTION_ORDER_GRACE_PERIOD,
                    this.cellDisposables
                );
                return;
            }

            const executionOrderLabel =
                typeof internalMetadata.executionOrder === 'number' ? `[${internalMetadata.executionOrder}]` : '[ ]';
            this._executionOrderContent.innerText = executionOrderLabel;

            // Call _updatePosition to refresh sticky status
            this._updatePosition();
        } else {
            this._executionOrderContent.innerText = '';
        }
    }

    override updateInternalLayoutNow(_element: ICellViewModel): void {
        this._updatePosition();
    }

    private _updatePosition() {
        if (!this.currentCell) {
            return;
        }

        if (this.currentCell.isInputCollapsed) {
            DOM.hide(this._executionOrderLabel);
            return;
        }

        // Only show the execution order label when the cell is running
        const cellIsRunning = !!this._notebookExecutionStateService.getCellExecution(this.currentCell.uri);

        // Store sticky state before potentially removing the class
        const wasSticky = this._executionOrderLabel.classList.contains('sticky');

        if (!cellIsRunning) {
            // Keep showing the execution order label but remove sticky class
            this._executionOrderLabel.classList.remove('sticky');

            // If we were sticky and cell stopped running, restore the proper content
            if (wasSticky) {
                const executionOrder = this.currentCell.internalMetadata.executionOrder;
                const executionOrderLabel = typeof executionOrder === 'number' ? `[${executionOrder}]` : '[ ]';
                this._executionOrderContent.innerText = executionOrderLabel;
            }
        }

        DOM.show(this._executionOrderLabel);
        let top = this.currentCell.layoutInfo.editorHeight - 22 + this.currentCell.layoutInfo.statusBarHeight;

        if (this.currentCell instanceof CodeCellViewModel) {
            const elementTop = this._notebookEditor.getAbsoluteTopOfElement(this.currentCell);
            const editorBottom = elementTop + this.currentCell.layoutInfo.outputContainerOffset;
            const scrollBottom = this._notebookEditor.scrollBottom;
            const lineHeight = 22;

            const statusBarVisible = this.currentCell.layoutInfo.statusBarHeight > 0;

            // Sticky mode: cell is running and editor is not fully visible
            const offset = editorBottom - scrollBottom;
            top -= offset;
            top = clamp(
                top,
                lineHeight + 12, // line height + padding for single line
                this.currentCell.layoutInfo.editorHeight - lineHeight + this.currentCell.layoutInfo.statusBarHeight
            );

            if (scrollBottom <= editorBottom && cellIsRunning) {
                const isAlreadyIcon = this._executionOrderContent.classList.contains('sticky-spinner');
                // Add a class when it's in sticky mode for special styling
                if (!isAlreadyIcon) {
                    this._executionOrderLabel.classList.add('sticky-spinner');
                    // Only recreate the content if we're newly becoming sticky
                    DOM.clearNode(this._executionOrderContent);
                    const icon = ThemeIcon.modify(executingStateIcon, 'spin');
                    DOM.append(this._executionOrderContent, ...renderLabelWithIcons(`$(${icon.id})`));
                }
                // When already sticky, we don't need to recreate the content
            } else if (!statusBarVisible && cellIsRunning) {
                // Status bar is hidden but cell is running: show execution order label at the bottom of the editor area
                const wasStickyHere = this._executionOrderLabel.classList.contains('sticky');
                this._executionOrderLabel.classList.remove('sticky');
                top = this.currentCell.layoutInfo.editorHeight - lineHeight; // Place at the bottom of the editor
                // Only update content if we were previously sticky or content is not correct
                const iconIsPresent = this._executionOrderContent.querySelector('.codicon') !== null;
                if (wasStickyHere || iconIsPresent) {
                    const executionOrder = this.currentCell.internalMetadata.executionOrder;
                    const executionOrderLabel = typeof executionOrder === 'number' ? `[${executionOrder}]` : '[ ]';
                    this._executionOrderContent.innerText = executionOrderLabel;
                }
            } else {
                // Only update if the current state is sticky
                const currentlySticky = this._executionOrderLabel.classList.contains('sticky');
                this._executionOrderLabel.classList.remove('sticky');

                // When transitioning from sticky to non-sticky, restore the proper content
                if (currentlySticky) {
                    const executionOrder = this.currentCell.internalMetadata.executionOrder;
                    const executionOrderLabel = typeof executionOrder === 'number' ? `[${executionOrder}]` : '[ ]';
                    this._executionOrderContent.innerText = executionOrderLabel;
                }
            }
        }

        this._executionOrderLabel.style.top = `${top}px`;
    }
}
