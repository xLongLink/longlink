/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { URI } from '@vswork/core/common/uri.js';
import { ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import { ICodeEditorService } from '@vswork/editor/browser/services/codeEditorService.js';
import { IEditorContribution, ScrollType } from '@vswork/editor/common/editorCommon.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ITextModelContentProvider, ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import { ITextResourceEditorInput } from '@vswork/platform/editor/common/editor.js';

import { applyTextEditorOptions } from '@/vs/workbench/common/editor/editorOptions.js';
import { SimpleCommentEditor } from '@/vs/workbench/contrib/comments/browser/simpleCommentEditor.js';

export class CommentsInputContentProvider extends Disposable implements ITextModelContentProvider, IEditorContribution {
    public static readonly ID = 'comments.input.contentProvider';

    constructor(
        @ITextModelService textModelService: ITextModelService,
        @ICodeEditorService codeEditorService: ICodeEditorService,
        @IModelService private readonly _modelService: IModelService,
        @ILanguageService private readonly _languageService: ILanguageService
    ) {
        super();
        this._register(textModelService.registerTextModelContentProvider(Schemas.commentsInput, this));

        this._register(
            codeEditorService.registerCodeEditorOpenHandler(
                (
                    input: ITextResourceEditorInput,
                    editor: ICodeEditor | null,
                    _sideBySide?: boolean
                ): Promise<ICodeEditor | null> => {
                    if (!(editor instanceof SimpleCommentEditor)) {
                        return Promise.resolve(null);
                    }

                    if (editor.getModel()?.uri.toString() !== input.resource.toString()) {
                        return Promise.resolve(null);
                    }

                    if (input.options) {
                        applyTextEditorOptions(input.options, editor, ScrollType.Immediate);
                    }
                    return Promise.resolve(editor);
                }
            )
        );
    }

    provideTextContent(resource: URI): Promise<ITextModel | null> {
        const existing = this._modelService.getModel(resource);
        return Promise.resolve(
            existing ?? this._modelService.createModel('', this._languageService.createById('markdown'), resource)
        );
    }
}
