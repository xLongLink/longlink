/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DOM from '@vswork/core/browser/dom.js';
import { CodeWindow } from '@vswork/core/browser/window.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';

import { IWebview } from '@/vs/workbench/contrib/webview/browser/webview.js';

/**
 * Allows webviews to monitor when an element in the VS Code editor is being dragged/dropped.
 *
 * This is required since webview end up eating the drag event. VS Code needs to see this
 * event so it can handle editor element drag drop.
 */
export class WebviewWindowDragMonitor extends Disposable {
    constructor(targetWindow: CodeWindow, getWebview: () => IWebview | undefined) {
        super();

        const onDragStart = () => {
            getWebview()?.windowDidDragStart();
        };

        const onDragEnd = () => {
            getWebview()?.windowDidDragEnd();
        };

        this._register(
            DOM.addDisposableListener(targetWindow, DOM.EventType.DRAG_START, () => {
                onDragStart();
            })
        );

        this._register(DOM.addDisposableListener(targetWindow, DOM.EventType.DRAG_END, onDragEnd));

        this._register(
            DOM.addDisposableListener(targetWindow, DOM.EventType.MOUSE_MOVE, (currentEvent) => {
                if (currentEvent.buttons === 0) {
                    onDragEnd();
                }
            })
        );

        this._register(
            DOM.addDisposableListener(targetWindow, DOM.EventType.DRAG, (event) => {
                if (event.shiftKey) {
                    onDragEnd();
                } else {
                    onDragStart();
                }
            })
        );

        this._register(
            DOM.addDisposableListener(targetWindow, DOM.EventType.DRAG_OVER, (event) => {
                if (event.shiftKey) {
                    onDragEnd();
                } else {
                    onDragStart();
                }
            })
        );
    }
}
