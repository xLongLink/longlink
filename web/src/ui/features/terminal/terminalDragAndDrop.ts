/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Orientation } from '@/ui/base/sash/sash.js';
import { DataTransfers } from '@/base/browser/dnd.js';
import * as dom from '@/base/browser/dom.js';
import { Emitter, Event } from '@/base/common/event.js';
import { Disposable, toDisposable } from '@/base/common/lifecycle.js';
import { URI } from '@/base/common/uri.js';
import { CodeDataTransfers, containsDragType } from '@/platform/dnd/browser/dnd.js';
import { IViewDescriptorService, ViewContainerLocation } from '@/workbench/common/views.js';
import {
    IRequestAddInstanceToGroupEvent,
    TerminalDataTransfers
} from '@/workbench/contrib/terminal/browser/terminal.js';
import {
    getDroppedResource,
    getTerminalResourcesFromDragEvent
} from '@/workbench/contrib/terminal/browser/terminalUri.js';
import { TERMINAL_VIEW_ID } from '@/workbench/contrib/terminal/common/terminal.js';
import { isHorizontal, IWorkbenchLayoutService } from '@/workbench/services/layout/browser/layoutService.js';

export class TerminalInstanceDragAndDropController extends Disposable implements dom.IDragAndDropObserverCallbacks {
    private _dropOverlay?: HTMLElement;

    private readonly _onDropFile = this._register(new Emitter<string | URI>());
    get onDropFile(): Event<string | URI> {
        return this._onDropFile.event;
    }
    private readonly _onDropTerminal = this._register(new Emitter<IRequestAddInstanceToGroupEvent>());
    get onDropTerminal(): Event<IRequestAddInstanceToGroupEvent> {
        return this._onDropTerminal.event;
    }

    constructor(
        private readonly _container: HTMLElement,
        @IWorkbenchLayoutService
        private readonly _layoutService: IWorkbenchLayoutService,
        @IViewDescriptorService
        private readonly _viewDescriptorService: IViewDescriptorService
    ) {
        super();
        this._register(toDisposable(() => this._clearDropOverlay()));
    }

    private _clearDropOverlay() {
        this._dropOverlay?.remove();
        this._dropOverlay = undefined;
    }

    onDragEnter(e: DragEvent) {
        if (
            !containsDragType(
                e,
                DataTransfers.FILES,
                DataTransfers.RESOURCES,
                TerminalDataTransfers.Terminals,
                CodeDataTransfers.FILES
            )
        ) {
            return;
        }

        if (!this._dropOverlay) {
            this._dropOverlay = document.createElement('div');
            this._dropOverlay.classList.add('terminal-drop-overlay');
        }

        // Dragging terminals
        if (containsDragType(e, TerminalDataTransfers.Terminals)) {
            const side = this._getDropSide(e);
            this._dropOverlay.classList.toggle('drop-before', side === 'before');
            this._dropOverlay.classList.toggle('drop-after', side === 'after');
        }

        if (!this._dropOverlay.parentElement) {
            this._container.appendChild(this._dropOverlay);
        }
    }
    onDragLeave(_e: DragEvent) {
        this._clearDropOverlay();
    }

    onDragEnd(_e: DragEvent) {
        this._clearDropOverlay();
    }

    onDragOver(e: DragEvent) {
        if (!e.dataTransfer || !this._dropOverlay) {
            return;
        }

        // Dragging terminals
        if (containsDragType(e, TerminalDataTransfers.Terminals)) {
            const side = this._getDropSide(e);
            this._dropOverlay.classList.toggle('drop-before', side === 'before');
            this._dropOverlay.classList.toggle('drop-after', side === 'after');
        }

        this._dropOverlay.style.opacity = '1';
    }

    onDrop(e: DragEvent) {
        this._clearDropOverlay();

        if (!e.dataTransfer) {
            return;
        }

        const terminalResources = getTerminalResourcesFromDragEvent(e);
        if (terminalResources) {
            for (const uri of terminalResources) {
                const side = this._getDropSide(e);
                this._onDropTerminal.fire({ uri, side });
            }
            return;
        }

        const path = getDroppedResource(e.dataTransfer);
        if (!path) {
            return;
        }

        this._onDropFile.fire(path);
    }

    private _getDropSide(e: DragEvent): 'before' | 'after' {
        const target = this._container;
        if (!target) {
            return 'after';
        }

        const rect = target.getBoundingClientRect();
        return this._getViewOrientation() === Orientation.HORIZONTAL
            ? e.clientX - rect.left < rect.width / 2
                ? 'before'
                : 'after'
            : e.clientY - rect.top < rect.height / 2
              ? 'before'
              : 'after';
    }

    private _getViewOrientation(): Orientation {
        const panelPosition = this._layoutService.getPanelPosition();
        const terminalLocation = this._viewDescriptorService.getViewLocationById(TERMINAL_VIEW_ID);
        return terminalLocation === ViewContainerLocation.Panel && isHorizontal(panelPosition)
            ? Orientation.HORIZONTAL
            : Orientation.VERTICAL;
    }
}
