/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import {
    AccessibleViewProviderId,
    AccessibleViewType,
    IAccessibleViewContentProvider
} from '@vswork/platform/accessibility/browser/accessibleView.js';
import { IAccessibleViewImplementation } from '@vswork/platform/accessibility/browser/accessibleViewRegistry.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';

import { ICodeEditor } from '@/vs/editor/browser/editorBrowser.js';
import { ICodeEditorService } from '@/vs/editor/browser/services/codeEditorService.js';
import { LineEdit } from '@/vs/editor/common/core/edits/lineEdit.js';
import { TextEdit } from '@/vs/editor/common/core/edits/textEdit.js';
import { TextModelText } from '@/vs/editor/common/model/textModelText.js';
import { InlineCompletionContextKeys } from '@/vs/editor/contrib/inlineCompletions/browser/controller/inlineCompletionContextKeys.js';
import { InlineCompletionsController } from '@/vs/editor/contrib/inlineCompletions/browser/controller/inlineCompletionsController.js';
import { InlineCompletionsModel } from '@/vs/editor/contrib/inlineCompletions/browser/model/inlineCompletionsModel.js';

export class InlineCompletionsAccessibleView implements IAccessibleViewImplementation {
    readonly type = AccessibleViewType.View;
    readonly priority = 95;
    readonly name = 'inline-completions';
    readonly when = ContextKeyExpr.or(
        InlineCompletionContextKeys.inlineSuggestionVisible,
        InlineCompletionContextKeys.inlineEditVisible
    );
    getProvider(accessor: ServicesAccessor) {
        const codeEditorService = accessor.get(ICodeEditorService);
        const editor = codeEditorService.getActiveCodeEditor() || codeEditorService.getFocusedCodeEditor();
        if (!editor) {
            return;
        }

        const model = InlineCompletionsController.get(editor)?.model.get();
        if (!model?.state.get()) {
            return;
        }

        return new InlineCompletionsAccessibleViewContentProvider(editor, model);
    }
}

class InlineCompletionsAccessibleViewContentProvider extends Disposable implements IAccessibleViewContentProvider {
    private readonly _onDidChangeContent: Emitter<void> = this._register(new Emitter<void>());
    public readonly onDidChangeContent: Event<void> = this._onDidChangeContent.event;
    public readonly options: { language: string | undefined; type: AccessibleViewType.View };
    constructor(
        private readonly _editor: ICodeEditor,
        private readonly _model: InlineCompletionsModel
    ) {
        super();
        this.options = {
            language: this._editor.getModel()?.getLanguageId() ?? undefined,
            type: AccessibleViewType.View
        };
    }

    public readonly id = AccessibleViewProviderId.InlineCompletions;
    public readonly verbositySettingKey = 'accessibility.verbosity.inlineCompletions';

    public provideContent(): string {
        const state = this._model.state.get();
        if (!state) {
            throw new Error('Inline completion is visible but state is not available');
        }
        if (state.kind === 'ghostText') {
            const lineText = this._model.textModel.getLineContent(state.primaryGhostText.lineNumber);
            const ghostText = state.primaryGhostText.renderForScreenReader(lineText);
            if (!ghostText) {
                throw new Error('Inline completion is visible but ghost text is not available');
            }
            return lineText + ghostText;
        } else {
            const text = new TextModelText(this._model.textModel);
            const lineEdit = LineEdit.fromTextEdit(new TextEdit(state.edits), text);
            return lineEdit.humanReadablePatch(text.getLines());
        }
    }
    public provideNextContent(): string | undefined {
        // asynchronously update the model and fire the event
        this._model
            .next()
            .then(() => this._onDidChangeContent.fire())
            .catch(onUnexpectedError);
        return undefined;
    }
    public providePreviousContent(): string | undefined {
        // asynchronously update the model and fire the event
        this._model
            .previous()
            .then(() => this._onDidChangeContent.fire())
            .catch(onUnexpectedError);
        return undefined;
    }
    public onClose(): void {
        this._model.stop();
        this._editor.focus();
    }
}
