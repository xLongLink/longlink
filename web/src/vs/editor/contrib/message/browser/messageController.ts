/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { MessageWidget } from '@/ui/editor/message/messageWidget.js';
import { renderMarkdown } from '@/vs/base/browser/markdownRenderer.js';
import { alert } from '@/ui/base/aria/aria.js';
import { onUnexpectedError } from '@/vs/base/common/errors.js';
import { Event } from '@/vs/base/common/event.js';
import { IMarkdownString, isMarkdownString } from '@/vs/base/common/htmlContent.js';
import { KeyCode } from '@/vs/base/common/keyCodes.js';
import { DisposableStore, MutableDisposable } from '@/vs/base/common/lifecycle.js';
import * as dom from '@/vs/base/browser/dom.js';
import * as nls from '@/vs/nls.js';
import { IContextKey, IContextKeyService, RawContextKey } from '@/vs/platform/contextkey/common/contextkey.js';
import { KeybindingWeight } from '@/vs/platform/keybinding/common/keybindingsRegistry.js';
import { openLinkFromMarkdown } from '@/vs/platform/markdown/browser/markdownRenderer.js';
import { IOpenerService } from '@/vs/platform/opener/common/opener.js';

import { ICodeEditor } from '@/vs/editor/browser/editorBrowser.js';
import {
    EditorCommand,
    EditorContributionInstantiation,
    registerEditorCommand,
    registerEditorContribution
} from '@/vs/editor/browser/editorExtensions.js';
import { getEditorMarkdownSanitizerConfig } from '@/vs/editor/browser/editorMarkdownSanitizer.js';
import { IPosition } from '@/vs/editor/common/core/position.js';
import { Range } from '@/vs/editor/common/core/range.js';
import { IEditorContribution } from '@/vs/editor/common/editorCommon.js';

export class MessageController implements IEditorContribution {
    public static readonly ID = 'editor.contrib.messageController';

    static readonly MESSAGE_VISIBLE = new RawContextKey<boolean>(
        'messageVisible',
        false,
        nls.localize('messageVisible', 'Whether the editor is currently showing an inline message')
    );

    static get(this: void, editor: ICodeEditor): MessageController | null {
        return editor.getContribution<MessageController>(MessageController.ID);
    }

    private readonly _editor: ICodeEditor;
    private readonly _visible: IContextKey<boolean>;
    private readonly _messageWidget = new MutableDisposable<MessageWidget>();
    private readonly _messageListeners = new DisposableStore();
    private _mouseOverMessage: boolean = false;

    constructor(
        editor: ICodeEditor,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IOpenerService private readonly _openerService: IOpenerService
    ) {
        this._editor = editor;
        this._visible = MessageController.MESSAGE_VISIBLE.bindTo(contextKeyService);
    }

    dispose(): void {
        this._messageListeners.dispose();
        this._messageWidget.dispose();
        this._visible.reset();
    }

    isVisible() {
        return this._visible.get();
    }

    showMessage(message: IMarkdownString | string, position: IPosition): void {
        alert(isMarkdownString(message) ? message.value : message);

        this._visible.set(true);
        this._messageWidget.clear();
        this._messageListeners.clear();

        if (isMarkdownString(message)) {
            const renderedMessage = this._messageListeners.add(
                renderMarkdown(message, {
                    sanitizerConfig: getEditorMarkdownSanitizerConfig(this._editor),
                    actionHandler: (url, mdStr) => {
                        this.closeMessage();
                        openLinkFromMarkdown(this._openerService, url, mdStr.isTrusted)?.catch(onUnexpectedError);
                    }
                })
            );
            this._messageWidget.value = new MessageWidget(this._editor, position, renderedMessage.element);
        } else {
            this._messageWidget.value = new MessageWidget(this._editor, position, message);
        }

        // close on blur (debounced to allow to tab into the message), cursor, model change, dispose
        this._messageListeners.add(
            Event.debounce(
                this._editor.onDidBlurEditorText,
                (last, event) => event,
                0
            )(() => {
                if (this._mouseOverMessage) {
                    return; // override when mouse over message
                }

                if (
                    this._messageWidget.value &&
                    dom.isAncestor(dom.getActiveElement(), this._messageWidget.value.getDomNode())
                ) {
                    return; // override when focus is inside the message
                }

                this.closeMessage();
            })
        );
        this._messageListeners.add(this._editor.onDidChangeCursorPosition(() => this.closeMessage()));
        this._messageListeners.add(this._editor.onDidDispose(() => this.closeMessage()));
        this._messageListeners.add(this._editor.onDidChangeModel(() => this.closeMessage()));
        this._messageListeners.add(
            dom.addDisposableListener(
                this._messageWidget.value.getDomNode(),
                dom.EventType.MOUSE_ENTER,
                () => (this._mouseOverMessage = true),
                true
            )
        );
        this._messageListeners.add(
            dom.addDisposableListener(
                this._messageWidget.value.getDomNode(),
                dom.EventType.MOUSE_LEAVE,
                () => (this._mouseOverMessage = false),
                true
            )
        );

        // close on mouse move
        let bounds: Range;
        this._messageListeners.add(
            this._editor.onMouseMove((e) => {
                // outside the text area
                if (!e.target.position) {
                    return;
                }

                if (!bounds) {
                    // define bounding box around position and first mouse occurance
                    bounds = new Range(position.lineNumber - 3, 1, e.target.position.lineNumber + 3, 1);
                } else if (!bounds.containsPosition(e.target.position)) {
                    // check if position is still in bounds
                    this.closeMessage();
                }
            })
        );
    }

    closeMessage(): void {
        this._visible.reset();
        this._messageListeners.clear();
        // Hand the widget over to the fade out so it isn't retained after it went away
        const messageWidget = this._messageWidget.clearAndLeak();
        if (messageWidget) {
            this._messageListeners.add(MessageWidget.fadeOut(messageWidget));
        }
    }
}

const MessageCommand = EditorCommand.bindToContribution<MessageController>(MessageController.get);

registerEditorCommand(
    new MessageCommand({
        id: 'leaveEditorMessage',
        precondition: MessageController.MESSAGE_VISIBLE,
        handler: (c) => c.closeMessage(),
        kbOpts: { weight: KeybindingWeight.EditorContrib + 30, primary: KeyCode.Escape }
    })
);

registerEditorContribution(MessageController.ID, MessageController, EditorContributionInstantiation.Lazy);
