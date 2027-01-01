/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import { derived, IObservable } from '@vswork/core/common/observable.js';
import { setTimeout0 } from '@vswork/core/common/platform.js';

import { InlineCompletionsModel, isSuggestionInViewport } from '@/vs/editor/contrib/inlineCompletions/browser/model/inlineCompletionsModel.js';
import { InlineSuggestHint } from '@/vs/editor/contrib/inlineCompletions/browser/model/inlineSuggestionItem.js';
import { InlineCompletionEditorType } from '@/vs/editor/contrib/inlineCompletions/browser/model/provideInlineCompletions.js';
import { InlineCompletionViewData, InlineCompletionViewKind, InlineEditTabAction } from '@/vs/editor/contrib/inlineCompletions/browser/view/inlineEdits/inlineEditsViewInterface.js';
import { InlineEditWithChanges } from '@/vs/editor/contrib/inlineCompletions/browser/view/inlineEdits/inlineEditWithChanges.js';

/**
 * Warning: This is not per inline edit id and gets created often.
 * @deprecated TODO@hediet remove
 */
export class ModelPerInlineEdit {
    readonly editorType: InlineCompletionEditorType;

    readonly displayLocation: InlineSuggestHint | undefined;

    /** Determines if the inline suggestion is fully in the view port */
    readonly inViewPort: IObservable<boolean>;

    readonly onDidAccept: Event<void>;

    constructor(
        private readonly _model: InlineCompletionsModel,
        readonly inlineEdit: InlineEditWithChanges,
        readonly tabAction: IObservable<InlineEditTabAction>
    ) {
        this.editorType = this._model.editorType;

        this.displayLocation = this.inlineEdit.inlineCompletion.hint;

        this.inViewPort = derived(this, (reader) =>
            isSuggestionInViewport(this._model.editor, this.inlineEdit.inlineCompletion, reader)
        );
        this.onDidAccept = this._model.onDidAccept;
    }

    accept(alternativeAction?: boolean) {
        this._model.accept(undefined, alternativeAction)?.catch(onUnexpectedError);
    }

    handleInlineEditShownNextFrame(viewKind: InlineCompletionViewKind, viewData: InlineCompletionViewData) {
        const item = this.inlineEdit.inlineCompletion;
        const timeWhenShown = Date.now();
        item.addRef();
        setTimeout0(() => {
            this._model.handleInlineSuggestionShown(item, viewKind, viewData, timeWhenShown)?.catch(onUnexpectedError);
            item.removeRef();
        });
    }
}
