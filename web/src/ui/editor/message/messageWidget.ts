/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '@/ui/editor/message/messageController.css';
import { DisposableStore, IDisposable, toDisposable } from '@/vs/base/common/lifecycle.js';
import * as dom from '@/vs/base/browser/dom.js';
import {
    ContentWidgetPositionPreference,
    ICodeEditor,
    IContentWidget,
    IContentWidgetPosition
} from '@/vs/editor/browser/editorBrowser.js';
import { IPosition } from '@/vs/editor/common/core/position.js';
import { ScrollType } from '@/vs/editor/common/editorCommon.js';
import { PositionAffinity } from '@/vs/editor/common/model.js';

export class MessageWidget implements IContentWidget {
    // Editor.IContentWidget.allowEditorOverflow
    readonly allowEditorOverflow = true;
    readonly suppressMouseDown = false;

    private readonly _editor: ICodeEditor;
    private readonly _position: IPosition;
    private readonly _domNode: HTMLDivElement;

    static fadeOut(messageWidget: MessageWidget): IDisposable {
        // Everything that references the widget lives in the store, which is emptied once the
        // fade out completes, so holding on to the returned disposable doesn't keep it alive
        const store = new DisposableStore();
        store.add(toDisposable(() => messageWidget.dispose()));
        store.add(dom.addDisposableListener(messageWidget.getDomNode(), 'animationend', () => store.dispose()));
        const handle = setTimeout(() => store.dispose(), 110);
        store.add(toDisposable(() => clearTimeout(handle)));
        messageWidget.getDomNode().classList.add('fadeOut');
        return store;
    }

    constructor(editor: ICodeEditor, { lineNumber, column }: IPosition, text: HTMLElement | string) {
        this._editor = editor;
        this._editor.revealLinesInCenterIfOutsideViewport(lineNumber, lineNumber, ScrollType.Smooth);
        this._position = { lineNumber, column };

        this._domNode = document.createElement('div');
        this._domNode.classList.add('monaco-editor-overlaymessage');
        this._domNode.style.marginLeft = '-6px';

        const anchorTop = document.createElement('div');
        anchorTop.classList.add('anchor', 'top');
        this._domNode.appendChild(anchorTop);

        const message = document.createElement('div');
        if (typeof text === 'string') {
            message.classList.add('message');
            message.textContent = text;
        } else {
            text.classList.add('message');
            message.appendChild(text);
        }
        this._domNode.appendChild(message);

        const anchorBottom = document.createElement('div');
        anchorBottom.classList.add('anchor', 'below');
        this._domNode.appendChild(anchorBottom);

        this._editor.addContentWidget(this);
        this._domNode.classList.add('fadeIn');
    }

    dispose() {
        this._editor.removeContentWidget(this);
    }

    getId(): string {
        return 'messageoverlay';
    }

    getDomNode(): HTMLElement {
        return this._domNode;
    }

    getPosition(): IContentWidgetPosition {
        return {
            position: this._position,
            preference: [ContentWidgetPositionPreference.ABOVE, ContentWidgetPositionPreference.BELOW],
            positionAffinity: PositionAffinity.Right
        };
    }

    afterRender(position: ContentWidgetPositionPreference | null): void {
        this._domNode.classList.toggle('below', position === ContentWidgetPositionPreference.BELOW);
    }
}
