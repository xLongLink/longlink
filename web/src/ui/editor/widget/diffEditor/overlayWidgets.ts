/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, IDisposable } from '@/vs/base/common/lifecycle.js';
import { ICodeEditor, IOverlayWidget } from '@/vs/editor/browser/editorBrowser.js';
import { applyStyle, type PlaceholderViewZone } from '@/vs/editor/browser/widget/diffEditor/utils.js';

export abstract class ViewZoneOverlayWidget extends Disposable {
    constructor(editor: ICodeEditor, viewZone: PlaceholderViewZone, htmlElement: HTMLElement) {
        super();

        this._register(new ManagedOverlayWidget(editor, htmlElement));
        this._register(applyStyle(htmlElement, { height: viewZone.actualHeight, top: viewZone.actualTop }));
    }
}

export class ManagedOverlayWidget implements IDisposable {
    private static _counter = 0;
    private readonly _overlayWidgetId = `managedOverlayWidget-${ManagedOverlayWidget._counter++}`;

    private readonly _overlayWidget: IOverlayWidget = {
        getId: () => this._overlayWidgetId,
        getDomNode: () => this._domElement,
        getPosition: () => null
    };

    constructor(
        private readonly _editor: ICodeEditor,
        private readonly _domElement: HTMLElement
    ) {
        this._editor.addOverlayWidget(this._overlayWidget);
    }

    dispose(): void {
        this._editor.removeOverlayWidget(this._overlayWidget);
    }
}
