/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@vswork/core/common/codicons.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { IReference } from '@vswork/core/common/lifecycle.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { IResolvedTextEditorModel, ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import { ITextResourceConfigurationService } from '@vswork/editor/common/services/textResourceConfiguration.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IFileDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { ILabelService } from '@vswork/platform/label/common/label.js';
import { registerIcon } from '@vswork/platform/theme/common/iconRegistry.js';

import { EditorInputCapabilities } from '@/vs/workbench/common/editor.js';
import { ICustomEditorLabelService } from '@/vs/workbench/services/editor/common/customEditorLabelService.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { IExtensionService } from '@/vs/workbench/services/extensions/common/extensions.js';
import { IFilesConfigurationService } from '@/vs/workbench/services/filesConfiguration/common/filesConfigurationService.js';
import { IPathService } from '@/vs/workbench/services/path/common/pathService.js';
import { IInteractiveHistoryService } from '@/vs/workbench/contrib/interactive/browser/interactiveHistoryService.js';
import { NotebookTextModel } from '@/vs/workbench/contrib/notebook/common/model/notebookTextModel.js';
import { CellEditType, CellKind, NotebookSetting } from '@/vs/workbench/contrib/notebook/common/notebookCommon.js';
import { ICompositeNotebookEditorInput, NotebookEditorInput } from '@/vs/workbench/contrib/notebook/common/notebookEditorInput.js';
import { INotebookEditorModelResolverService } from '@/vs/workbench/contrib/notebook/common/notebookEditorModelResolverService.js';
import { INotebookService } from '@/vs/workbench/contrib/notebook/common/notebookService.js';

const replTabIcon = registerIcon(
    'repl-editor-label-icon',
    Codicon.debugLineByLine,
    localize('replEditorLabelIcon', 'Icon of the REPL editor label.')
);

export class ReplEditorInput extends NotebookEditorInput implements ICompositeNotebookEditorInput {
    static override ID: string = 'workbench.editorinputs.replEditorInput';

    private inputModelRef: IReference<IResolvedTextEditorModel> | undefined;
    private isScratchpad: boolean;
    private label: string;
    private isDisposing = false;

    constructor(
        resource: URI,
        label: string | undefined,
        @INotebookService _notebookService: INotebookService,
        @INotebookEditorModelResolverService
        _notebookModelResolverService: INotebookEditorModelResolverService,
        @IFileDialogService _fileDialogService: IFileDialogService,
        @ILabelService labelService: ILabelService,
        @IFileService fileService: IFileService,
        @IFilesConfigurationService
        filesConfigurationService: IFilesConfigurationService,
        @IExtensionService extensionService: IExtensionService,
        @IEditorService editorService: IEditorService,
        @ITextResourceConfigurationService
        textResourceConfigurationService: ITextResourceConfigurationService,
        @ICustomEditorLabelService
        customEditorLabelService: ICustomEditorLabelService,
        @IInteractiveHistoryService
        public readonly historyService: IInteractiveHistoryService,
        @ITextModelService private readonly _textModelService: ITextModelService,
        @IConfigurationService configurationService: IConfigurationService,
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService,
        @IPathService pathService: IPathService
    ) {
        super(
            resource,
            undefined,
            'jupyter-notebook',
            {},
            _notebookService,
            _notebookModelResolverService,
            _fileDialogService,
            labelService,
            fileService,
            filesConfigurationService,
            extensionService,
            editorService,
            textResourceConfigurationService,
            customEditorLabelService,
            environmentService,
            pathService
        );
        this.isScratchpad =
            resource.scheme === 'untitled' &&
            configurationService.getValue<boolean>(NotebookSetting.InteractiveWindowPromptToSave) !== true;
        this.label = label ?? this.createEditorLabel(resource);
    }

    override getIcon(): ThemeIcon | undefined {
        return replTabIcon;
    }

    private createEditorLabel(resource: URI | undefined): string {
        if (!resource) {
            return 'REPL';
        }

        if (resource.scheme === 'untitled') {
            const match = new RegExp('Untitled-(\\d+).').exec(resource.path);
            if (match?.length === 2) {
                return `REPL - ${match[1]}`;
            }
        }

        const filename = resource.path.split('/').pop();
        return filename ? `REPL - ${filename}` : 'REPL';
    }

    override get typeId(): string {
        return ReplEditorInput.ID;
    }

    override get editorId(): string | undefined {
        return 'repl';
    }

    override getName() {
        return this.label;
    }

    get editorInputs() {
        return [this];
    }

    override get capabilities() {
        const capabilities = super.capabilities;
        const scratchPad = this.isScratchpad ? EditorInputCapabilities.Scratchpad : 0;

        return capabilities | EditorInputCapabilities.Readonly | scratchPad;
    }

    override async resolve() {
        const model = await super.resolve();
        if (model) {
            this.ensureInputBoxCell(model.notebook);
        }

        return model;
    }

    private ensureInputBoxCell(notebook: NotebookTextModel) {
        const lastCell = notebook.cells[notebook.cells.length - 1];

        if (
            !lastCell ||
            lastCell.cellKind === CellKind.Markup ||
            lastCell.outputs.length > 0 ||
            lastCell.internalMetadata.executionOrder !== undefined
        ) {
            notebook.applyEdits(
                [
                    {
                        editType: CellEditType.Replace,
                        index: notebook.cells.length,
                        count: 0,
                        cells: [
                            { cellKind: CellKind.Code, language: 'python', mime: undefined, outputs: [], source: '' }
                        ]
                    }
                ],
                true,
                undefined,
                () => undefined,
                undefined,
                false
            );
        }
    }

    async resolveInput(notebook: NotebookTextModel) {
        if (this.inputModelRef) {
            return this.inputModelRef.object.textEditorModel;
        }
        const lastCell = notebook.cells[notebook.cells.length - 1];
        if (!lastCell) {
            throw new Error('The REPL editor requires at least one cell for the input box.');
        }

        this.inputModelRef = await this._textModelService.createModelReference(lastCell.uri);
        return this.inputModelRef.object.textEditorModel;
    }

    override dispose() {
        if (!this.isDisposing) {
            this.isDisposing = true;
            this.editorModelReference?.object.revert({ soft: true })?.catch(onUnexpectedError);
            this.inputModelRef?.dispose();
            super.dispose();
        }
    }
}
