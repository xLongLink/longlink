/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDisposable } from '@/vs/base/common/lifecycle.js';
import * as nls from '@/vs/nls.js';
import { IContextKeyService, RawContextKey } from '@/vs/platform/contextkey/common/contextkey.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';
import { createDecorator } from '@/vs/platform/instantiation/common/instantiation.js';
import { ICodeEditor } from '@/vs/editor/browser/editorBrowser.js';
import { EditorContributionInstantiation, registerEditorContribution } from '@/vs/editor/browser/editorExtensions.js';
import { EmbeddedCodeEditorWidget } from '@/ui/editor/widget/codeEditor/embeddedCodeEditorWidget.js';
import { IEditorContribution } from '@/vs/editor/common/editorCommon.js';
import type { PeekViewWidget } from '@/ui/editor/peekView/peekView.js';

export const IPeekViewService = createDecorator<IPeekViewService>('IPeekViewService');
export interface IPeekViewService {
    readonly _serviceBrand: undefined;
    addExclusiveWidget(editor: ICodeEditor, widget: PeekViewWidget): void;
}

registerSingleton(
    IPeekViewService,
    class implements IPeekViewService {
        declare readonly _serviceBrand: undefined;

        private readonly _widgets = new Map<ICodeEditor, { widget: PeekViewWidget; listener: IDisposable }>();

        addExclusiveWidget(editor: ICodeEditor, widget: PeekViewWidget): void {
            const existing = this._widgets.get(editor);
            if (existing) {
                existing.listener.dispose();
                existing.widget.dispose();
            }
            const remove = () => {
                const data = this._widgets.get(editor);
                if (data && data.widget === widget) {
                    data.listener.dispose();
                    this._widgets.delete(editor);
                }
            };
            this._widgets.set(editor, { widget, listener: widget.onDidClose(remove) });
        }
    },
    InstantiationType.Delayed
);

const inPeekEditor = new RawContextKey<boolean>(
    'inReferenceSearchEditor',
    true,
    nls.localize('inReferenceSearchEditor', 'Whether the current code editor is embedded inside peek')
);
export const PeekContext = { inPeekEditor, notInPeekEditor: inPeekEditor.toNegated() };

class PeekContextController implements IEditorContribution {
    static readonly ID = 'editor.contrib.referenceController';

    constructor(editor: ICodeEditor, @IContextKeyService contextKeyService: IContextKeyService) {
        if (editor instanceof EmbeddedCodeEditorWidget) {
            PeekContext.inPeekEditor.bindTo(contextKeyService);
        }
    }

    dispose(): void {}
}

registerEditorContribution(PeekContextController.ID, PeekContextController, EditorContributionInstantiation.Eager); // eager because it needs to define a context key
