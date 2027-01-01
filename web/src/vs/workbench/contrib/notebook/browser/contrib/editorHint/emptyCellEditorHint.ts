/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Schemas } from '@vswork/core/common/network.js';
import { ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import {
    EditorContributionInstantiation,
    registerEditorContribution
} from '@vswork/editor/browser/editorExtensions.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';

import { IEditorResolverService } from '@/vs/workbench/services/editor/common/editorResolverService.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { EmptyTextEditorHintContribution } from '@/vs/workbench/contrib/codeEditor/browser/emptyTextEditorHint/emptyTextEditorHintController.js';
import { getNotebookEditorFromEditorPane } from '@/vs/workbench/contrib/notebook/browser/notebookBrowser.js';

export class EmptyCellEditorHintContribution extends EmptyTextEditorHintContribution {
    public static readonly CONTRIB_ID = 'notebook.editor.contrib.emptyCellEditorHint';
    constructor(
        editor: ICodeEditor,
        @IEditorService private readonly _editorService: IEditorService,
        @IConfigurationService configurationService: IConfigurationService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IEditorResolverService editorResolverService: IEditorResolverService
    ) {
        super(editor, configurationService, instantiationService, editorResolverService);

        const activeEditor = getNotebookEditorFromEditorPane(this._editorService.activeEditorPane);
        if (!activeEditor) {
            return;
        }

        this._register(activeEditor.onDidChangeActiveCell(() => this.update()));
    }

    protected override shouldRenderHint(): boolean {
        const model = this.editor.getModel();
        if (!model) {
            return false;
        }

        const isNotebookCell = model?.uri.scheme === Schemas.vscodeNotebookCell;
        if (!isNotebookCell) {
            return false;
        }

        const activeEditor = getNotebookEditorFromEditorPane(this._editorService.activeEditorPane);
        if (!activeEditor || !activeEditor.isDisposed) {
            return false;
        }

        const shouldRenderHint = super.shouldRenderHint();
        if (!shouldRenderHint) {
            return false;
        }

        const activeCell = activeEditor.getActiveCell();

        if (activeCell?.uri.fragment !== model.uri.fragment) {
            return false;
        }

        return true;
    }
}

registerEditorContribution(
    EmptyCellEditorHintContribution.CONTRIB_ID,
    EmptyCellEditorHintContribution,
    EditorContributionInstantiation.Eager
); // eager because it needs to render a help message
