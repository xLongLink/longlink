/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DOM from '@vswork/core/browser/dom.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable, DisposableStore, MutableDisposable } from '@vswork/core/common/lifecycle.js';

import { ICellExecutionStateChangedEvent } from '@/vs/workbench/contrib/notebook/common/notebookExecutionStateService.js';
import { ICellViewModel } from '@/vs/workbench/contrib/notebook/browser/notebookBrowser.js';
import { CellViewModelStateChangeEvent } from '@/vs/workbench/contrib/notebook/browser/notebookViewEvents.js';

/**
 * A content part is a non-floating element that is rendered inside a cell.
 * The rendering of the content part is synchronous to avoid flickering.
 */
export abstract class CellContentPart extends Disposable {
    protected currentCell: ICellViewModel | undefined;
    protected readonly cellDisposables = this._register(new DisposableStore());

    constructor() {
        super();
    }

    /**
     * Prepare model for cell part rendering
     * No DOM operations recommended within this operation
     */
    prepareRenderCell(_element: ICellViewModel): void {}

    /**
     * Update the DOM for the cell `element`
     */
    renderCell(element: ICellViewModel): void {
        this.currentCell = element;
        safeInvokeNoArg(() => this.didRenderCell(element));
    }

    didRenderCell(_element: ICellViewModel): void {}

    /**
     * Dispose any disposables generated from `didRenderCell`
     */
    unrenderCell(_element: ICellViewModel): void {
        this.currentCell = undefined;
        this.cellDisposables.clear();
    }

    /**
     * Perform DOM read operations to prepare for the list/cell layout update.
     */
    prepareLayout(): void {}

    /**
     * Update internal DOM (top positions) per cell layout info change
     * Note that a cell part doesn't need to call `DOM.scheduleNextFrame`,
     * the list view will ensure that layout call is invoked in the right frame
     */
    updateInternalLayoutNow(_element: ICellViewModel): void {}

    /**
     * Update per cell state change
     */
    updateState(_element: ICellViewModel, _e: CellViewModelStateChangeEvent): void {}

    /**
     * Update per execution state change.
     */
    updateForExecutionState(_element: ICellViewModel, _e: ICellExecutionStateChangedEvent): void {}
}

/**
 * An overlay part renders on top of other components.
 * The rendering of the overlay part might be postponed to the next animation frame to avoid forced reflow.
 */
export abstract class CellOverlayPart extends Disposable {
    protected currentCell: ICellViewModel | undefined;
    protected readonly cellDisposables = this._register(new DisposableStore());

    constructor() {
        super();
    }

    /**
     * Prepare model for cell part rendering
     * No DOM operations recommended within this operation
     */
    prepareRenderCell(_element: ICellViewModel): void {}

    /**
     * Update the DOM for the cell `element`
     */
    renderCell(element: ICellViewModel): void {
        this.currentCell = element;
        this.didRenderCell(element);
    }

    didRenderCell(_element: ICellViewModel): void {}

    /**
     * Dispose any disposables generated from `didRenderCell`
     */
    unrenderCell(_element: ICellViewModel): void {
        this.currentCell = undefined;
        this.cellDisposables.clear();
    }

    /**
     * Update internal DOM (top positions) per cell layout info change
     * Note that a cell part doesn't need to call `DOM.scheduleNextFrame`,
     * the list view will ensure that layout call is invoked in the right frame
     */
    updateInternalLayoutNow(_element: ICellViewModel): void {}

    /**
     * Update per cell state change
     */
    updateState(_element: ICellViewModel, _e: CellViewModelStateChangeEvent): void {}

    /**
     * Update per execution state change.
     */
    updateForExecutionState(_element: ICellViewModel, _e: ICellExecutionStateChangedEvent): void {}
}

function safeInvokeNoArg<T>(func: () => T): T | null {
    try {
        return func();
    } catch (e) {
        onUnexpectedError(e);
        return null;
    }
}

export class CellPartsCollection extends Disposable {
    private readonly _scheduledOverlayRendering = this._register(new MutableDisposable());
    private readonly _scheduledOverlayUpdateState = this._register(new MutableDisposable());
    private readonly _scheduledOverlayUpdateExecutionState = this._register(new MutableDisposable());

    constructor(
        private readonly targetWindow: Window,
        private readonly contentParts: readonly CellContentPart[],
        private readonly overlayParts: readonly CellOverlayPart[]
    ) {
        super();
    }

    concatContentPart(other: readonly CellContentPart[], targetWindow: Window): CellPartsCollection {
        return new CellPartsCollection(targetWindow, this.contentParts.concat(other), this.overlayParts);
    }

    concatOverlayPart(other: readonly CellOverlayPart[], targetWindow: Window): CellPartsCollection {
        return new CellPartsCollection(targetWindow, this.contentParts, this.overlayParts.concat(other));
    }

    scheduleRenderCell(element: ICellViewModel): void {
        // prepare model
        for (const part of this.contentParts) {
            safeInvokeNoArg(() => part.prepareRenderCell(element));
        }

        for (const part of this.overlayParts) {
            safeInvokeNoArg(() => part.prepareRenderCell(element));
        }

        // render content parts
        for (const part of this.contentParts) {
            safeInvokeNoArg(() => part.renderCell(element));
        }

        this._scheduledOverlayRendering.value = DOM.modify(this.targetWindow, () => {
            for (const part of this.overlayParts) {
                safeInvokeNoArg(() => part.renderCell(element));
            }
        });
    }

    unrenderCell(element: ICellViewModel): void {
        for (const part of this.contentParts) {
            safeInvokeNoArg(() => part.unrenderCell(element));
        }

        this._scheduledOverlayRendering.value = undefined;
        this._scheduledOverlayUpdateState.value = undefined;
        this._scheduledOverlayUpdateExecutionState.value = undefined;

        for (const part of this.overlayParts) {
            safeInvokeNoArg(() => part.unrenderCell(element));
        }
    }

    updateInternalLayoutNow(viewCell: ICellViewModel) {
        for (const part of this.contentParts) {
            safeInvokeNoArg(() => part.updateInternalLayoutNow(viewCell));
        }

        for (const part of this.overlayParts) {
            safeInvokeNoArg(() => part.updateInternalLayoutNow(viewCell));
        }
    }

    prepareLayout() {
        for (const part of this.contentParts) {
            safeInvokeNoArg(() => part.prepareLayout());
        }
    }

    updateState(viewCell: ICellViewModel, e: CellViewModelStateChangeEvent) {
        for (const part of this.contentParts) {
            safeInvokeNoArg(() => part.updateState(viewCell, e));
        }

        this._scheduledOverlayUpdateState.value = DOM.modify(this.targetWindow, () => {
            for (const part of this.overlayParts) {
                safeInvokeNoArg(() => part.updateState(viewCell, e));
            }
        });
    }

    updateForExecutionState(viewCell: ICellViewModel, e: ICellExecutionStateChangedEvent) {
        for (const part of this.contentParts) {
            safeInvokeNoArg(() => part.updateForExecutionState(viewCell, e));
        }

        this._scheduledOverlayUpdateExecutionState.value = DOM.modify(this.targetWindow, () => {
            for (const part of this.overlayParts) {
                safeInvokeNoArg(() => part.updateForExecutionState(viewCell, e));
            }
        });
    }
}
