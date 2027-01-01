/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter } from '@vswork/core/common/event.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { IExtensionDescription } from '@vswork/platform/extensions/common/extensions.js';
import type * as vscode from 'vscode';

import { asWebviewUri, webviewGenericCspSource, WebviewRemoteInfo } from '@/vs/workbench/contrib/webview/common/webview.js';
import { ExtHostEditorInsetsShape, MainThreadEditorInsetsShape } from '@/vs/workbench/api/common/extHost.protocol.js';
import { ExtHostTextEditor } from '@/vs/workbench/api/common/extHostTextEditor.js';
import { ExtHostEditors } from '@/vs/workbench/api/common/extHostTextEditors.js';

export class ExtHostEditorInsets implements ExtHostEditorInsetsShape {
    private _handlePool = 0;
    private readonly _disposables = new DisposableStore();
    private _insets = new Map<
        number,
        { editor: vscode.TextEditor; inset: vscode.WebviewEditorInset; onDidReceiveMessage: Emitter<unknown> }
    >();

    constructor(
        private readonly _proxy: MainThreadEditorInsetsShape,
        private readonly _editors: ExtHostEditors,
        private readonly _remoteInfo: WebviewRemoteInfo
    ) {
        // dispose editor inset whenever the hosting editor goes away
        this._disposables.add(
            _editors.onDidChangeVisibleTextEditors(() => {
                const visibleEditor = _editors.getVisibleTextEditors();
                for (const value of this._insets.values()) {
                    if (visibleEditor.indexOf(value.editor) < 0) {
                        value.inset.dispose(); // will remove from `this._insets`
                    }
                }
            })
        );
    }

    dispose(): void {
        this._insets.forEach((value) => value.inset.dispose());
        this._disposables.dispose();
    }

    createWebviewEditorInset(
        editor: vscode.TextEditor,
        line: number,
        height: number,
        options: vscode.WebviewOptions | undefined,
        extension: IExtensionDescription
    ): vscode.WebviewEditorInset {
        let apiEditor: ExtHostTextEditor | undefined;
        for (const candidate of this._editors.getVisibleTextEditors(true)) {
            if (candidate.value === editor) {
                apiEditor = candidate;
                break;
            }
        }
        if (!apiEditor) {
            throw new Error('not a visible editor');
        }

        const remoteInfo = this._remoteInfo;
        const proxy = this._proxy;
        const insets = this._insets;
        const handle = this._handlePool++;
        const onDidReceiveMessage = new Emitter<unknown>();
        const onDidDispose = new Emitter<void>();

        const webview = new (class implements vscode.Webview {
            private _html: string = '';
            private _options: vscode.WebviewOptions = Object.create(null) as vscode.WebviewOptions;

            asWebviewUri(resource: vscode.Uri): vscode.Uri {
                return asWebviewUri(resource, remoteInfo);
            }

            get cspSource(): string {
                return webviewGenericCspSource;
            }

            set options(value: vscode.WebviewOptions) {
                this._options = value;
                proxy.$setOptions(handle, value);
            }

            get options(): vscode.WebviewOptions {
                return this._options;
            }

            set html(value: string) {
                this._html = value;
                proxy.$setHtml(handle, value);
            }

            get html(): string {
                return this._html;
            }

            get onDidReceiveMessage(): vscode.Event<unknown> {
                return onDidReceiveMessage.event;
            }

            postMessage(message: unknown): PromiseLike<boolean> {
                return proxy.$postMessage(handle, message);
            }
        })();

        const inset = new (class implements vscode.WebviewEditorInset {
            readonly editor: vscode.TextEditor = editor;
            readonly line: number = line;
            readonly height: number = height;
            readonly webview: vscode.Webview = webview;
            readonly onDidDispose: vscode.Event<void> = onDidDispose.event;

            dispose(): void {
                if (insets.delete(handle)) {
                    proxy.$disposeEditorInset(handle);
                    onDidDispose.fire();

                    // final cleanup
                    onDidDispose.dispose();
                    onDidReceiveMessage.dispose();
                }
            }
        })();

        this._proxy
            .$createEditorInset(
                handle,
                apiEditor.id,
                apiEditor.value.document.uri,
                line + 1,
                height,
                options || {},
                extension.identifier,
                extension.extensionLocation
            )
            ?.catch(onUnexpectedError);
        this._insets.set(handle, { editor, inset, onDidReceiveMessage });

        return inset;
    }

    $onDidDispose(handle: number): void {
        const value = this._insets.get(handle);
        if (value) {
            value.inset.dispose();
        }
    }

    $onDidReceiveMessage(handle: number, message: unknown): void {
        const value = this._insets.get(handle);
        value?.onDidReceiveMessage.fire(message);
    }
}
