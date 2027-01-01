/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import * as nls from '@vswork/core/nls.js';
import { ServicesAccessor } from '@vswork/editor/browser/editorExtensions.js';
import { IBulkEditService, ResourceTextEdit } from '@vswork/editor/browser/services/bulkEditService.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import { Action2, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';

import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { NotebookSetting } from '@/vs/workbench/contrib/notebook/common/notebookCommon.js';
import { isNotebookEditorInput } from '@/vs/workbench/contrib/notebook/common/notebookEditorInput.js';
import { INotebookEditorService } from '@/vs/workbench/contrib/notebook/browser/services/notebookEditorService.js';

export class NotebookIndentUsingTabs extends Action2 {
    public static readonly ID = 'notebook.action.indentUsingTabs';

    constructor() {
        super({
            id: NotebookIndentUsingTabs.ID,
            title: nls.localize('indentUsingTabs', 'Indent Using Tabs'),
            precondition: undefined
        });
    }

    override run(accessor: ServicesAccessor, ..._args: unknown[]): void {
        changeNotebookIndentation(accessor, false, false);
    }
}

export class NotebookIndentUsingSpaces extends Action2 {
    public static readonly ID = 'notebook.action.indentUsingSpaces';

    constructor() {
        super({
            id: NotebookIndentUsingSpaces.ID,
            title: nls.localize('indentUsingSpaces', 'Indent Using Spaces'),
            precondition: undefined
        });
    }

    override run(accessor: ServicesAccessor, ..._args: unknown[]): void {
        changeNotebookIndentation(accessor, true, false);
    }
}

export class NotebookChangeTabDisplaySize extends Action2 {
    public static readonly ID = 'notebook.action.changeTabDisplaySize';

    constructor() {
        super({
            id: NotebookChangeTabDisplaySize.ID,
            title: nls.localize('changeTabDisplaySize', 'Change Tab Display Size'),
            precondition: undefined
        });
    }

    override run(accessor: ServicesAccessor, ..._args: unknown[]): void {
        changeNotebookIndentation(accessor, true, true);
    }
}

export class NotebookIndentationToSpacesAction extends Action2 {
    public static readonly ID = 'notebook.action.convertIndentationToSpaces';

    constructor() {
        super({
            id: NotebookIndentationToSpacesAction.ID,
            title: nls.localize('convertIndentationToSpaces', 'Convert Indentation to Spaces'),
            precondition: undefined
        });
    }

    override run(accessor: ServicesAccessor, ..._args: unknown[]): void {
        convertNotebookIndentation(accessor, true);
    }
}

export class NotebookIndentationToTabsAction extends Action2 {
    public static readonly ID = 'notebook.action.convertIndentationToTabs';

    constructor() {
        super({
            id: NotebookIndentationToTabsAction.ID,
            title: nls.localize('convertIndentationToTabs', 'Convert Indentation to Tabs'),
            precondition: undefined
        });
    }

    override run(accessor: ServicesAccessor, ..._args: unknown[]): void {
        convertNotebookIndentation(accessor, false);
    }
}

function changeNotebookIndentation(accessor: ServicesAccessor, insertSpaces: boolean, displaySizeOnly: boolean) {
    const editorService = accessor.get(IEditorService);
    const configurationService = accessor.get(IConfigurationService);
    const notebookEditorService = accessor.get(INotebookEditorService);
    const quickInputService = accessor.get(IQuickInputService);

    // keep this check here to pop on non-notebook actions
    const activeInput = editorService.activeEditorPane?.input;
    const isNotebook = isNotebookEditorInput(activeInput);
    if (!isNotebook) {
        return;
    }

    // get notebook editor to access all codeEditors
    const notebookEditor = notebookEditorService.retrieveExistingWidgetFromURI(activeInput.resource)?.value;
    if (!notebookEditor) {
        return;
    }

    const picks = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ id: n.toString(), label: n.toString() }));

    // store the initial values of the configuration
    const initialConfig = configurationService.getValue<Record<string, unknown>>(
        NotebookSetting.cellEditorOptionsCustomizations
    );
    const initialInsertSpaces = initialConfig['editor.insertSpaces'];
    // remove the initial values from the configuration
    delete initialConfig['editor.indentSize'];
    delete initialConfig['editor.tabSize'];
    delete initialConfig['editor.insertSpaces'];

    setTimeout(() => {
        quickInputService
            .pick(picks, {
                placeHolder: nls.localize(
                    { key: 'selectTabWidth', comment: ['Tab corresponds to the tab key'] },
                    'Select Tab Size for Current File'
                )
            })
            .then((pick) => {
                if (pick) {
                    const pickedVal = parseInt(pick.label, 10);
                    if (displaySizeOnly) {
                        configurationService
                            .updateValue(NotebookSetting.cellEditorOptionsCustomizations, {
                                ...initialConfig,
                                'editor.tabSize': pickedVal,
                                'editor.indentSize': pickedVal,
                                'editor.insertSpaces': initialInsertSpaces
                            })
                            ?.catch(onUnexpectedError);
                    } else {
                        configurationService
                            .updateValue(NotebookSetting.cellEditorOptionsCustomizations, {
                                ...initialConfig,
                                'editor.tabSize': pickedVal,
                                'editor.indentSize': pickedVal,
                                'editor.insertSpaces': insertSpaces
                            })
                            ?.catch(onUnexpectedError);
                    }
                }
            })
            .catch(onUnexpectedError);
    }, 50 /* quick input is sensitive to being opened so soon after another */);
}

function convertNotebookIndentation(accessor: ServicesAccessor, tabsToSpaces: boolean): void {
    const editorService = accessor.get(IEditorService);
    const configurationService = accessor.get(IConfigurationService);
    const logService = accessor.get(ILogService);
    const textModelService = accessor.get(ITextModelService);
    const notebookEditorService = accessor.get(INotebookEditorService);
    const bulkEditService = accessor.get(IBulkEditService);

    // keep this check here to pop on non-notebook
    const activeInput = editorService.activeEditorPane?.input;
    const isNotebook = isNotebookEditorInput(activeInput);
    if (!isNotebook) {
        return;
    }

    // get notebook editor to access all codeEditors
    const notebookTextModel = notebookEditorService.retrieveExistingWidgetFromURI(activeInput.resource)?.value
        ?.textModel;
    if (!notebookTextModel) {
        return;
    }

    const disposable = new DisposableStore();
    try {
        Promise.all(
            notebookTextModel.cells.map(async (cell) => {
                const ref = await textModelService.createModelReference(cell.uri);
                disposable.add(ref);
                const textEditorModel = ref.object.textEditorModel;

                const modelOpts = cell.textModel?.getOptions();
                if (!modelOpts) {
                    return;
                }

                const edits = getIndentationEditOperations(textEditorModel, modelOpts.tabSize, tabsToSpaces);

                bulkEditService
                    .apply(edits, {
                        label: nls.localize('convertIndentation', 'Convert Indentation'),
                        code: 'undoredo.convertIndentation'
                    })
                    ?.catch(onUnexpectedError);
            })
        )
            .then(() => {
                // store the initial values of the configuration
                const initialConfig = configurationService.getValue<Record<string, unknown>>(
                    NotebookSetting.cellEditorOptionsCustomizations
                );
                const initialIndentSize = initialConfig['editor.indentSize'];
                const initialTabSize = initialConfig['editor.tabSize'];
                // remove the initial values from the configuration
                delete initialConfig['editor.indentSize'];
                delete initialConfig['editor.tabSize'];
                delete initialConfig['editor.insertSpaces'];

                configurationService
                    .updateValue(NotebookSetting.cellEditorOptionsCustomizations, {
                        ...initialConfig,
                        'editor.tabSize': initialTabSize,
                        'editor.indentSize': initialIndentSize,
                        'editor.insertSpaces': tabsToSpaces
                    })
                    ?.catch(onUnexpectedError);
                disposable.dispose();
            })
            .catch(onUnexpectedError);
    } catch {
        logService.error('Failed to convert indentation to spaces for notebook cells.');
    }
}

function getIndentationEditOperations(model: ITextModel, tabSize: number, tabsToSpaces: boolean): ResourceTextEdit[] {
    if (model.getLineCount() === 1 && model.getLineMaxColumn(1) === 1) {
        // Model is empty
        return [];
    }

    let spaces = '';
    for (let i = 0; i < tabSize; i++) {
        spaces += ' ';
    }

    const spacesRegExp = new RegExp(spaces, 'gi');

    const edits: ResourceTextEdit[] = [];
    for (let lineNumber = 1, lineCount = model.getLineCount(); lineNumber <= lineCount; lineNumber++) {
        let lastIndentationColumn = model.getLineFirstNonWhitespaceColumn(lineNumber);
        if (lastIndentationColumn === 0) {
            lastIndentationColumn = model.getLineMaxColumn(lineNumber);
        }

        if (lastIndentationColumn === 1) {
            continue;
        }

        const originalIndentationRange = new Range(lineNumber, 1, lineNumber, lastIndentationColumn);
        const originalIndentation = model.getValueInRange(originalIndentationRange);
        const newIndentation = tabsToSpaces
            ? originalIndentation.replace(/\t/gi, spaces)
            : originalIndentation.replace(spacesRegExp, '\t');
        edits.push(new ResourceTextEdit(model.uri, { range: originalIndentationRange, text: newIndentation }));
    }
    return edits;
}

registerAction2(NotebookIndentUsingSpaces);
registerAction2(NotebookIndentUsingTabs);
registerAction2(NotebookChangeTabDisplaySize);
registerAction2(NotebookIndentationToSpacesAction);
registerAction2(NotebookIndentationToTabsAction);
