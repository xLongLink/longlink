/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';

import { ISingleEditOperation } from '../../../../src/vs/editor/common/core/editOperation.js';
import { IRange } from '../../../../src/vs/editor/common/core/range.js';
import { ISelection, Selection } from '../../../../src/vs/editor/common/core/selection.js';
import { ICommand, IEditOperationBuilder } from '../../../../src/vs/editor/common/editorCommon.js';
import { ITextModel } from '../../../../src/vs/editor/common/model.js';
import { instantiateTextModel } from '../common/testTextModel.js';
import { createCodeEditorServices, instantiateTestCodeEditor } from './testCodeEditor.js';

export function testCommand(
    lines: string[],
    languageId: string | null,
    selection: Selection,
    commandFactory: (accessor: ServicesAccessor, selection: Selection) => ICommand,
    expectedLines: string[],
    expectedSelection: Selection,
    forceTokenization?: boolean,
    prepare?: (accessor: ServicesAccessor, disposables: DisposableStore) => void
): void {
    const disposables = new DisposableStore();
    const instantiationService = createCodeEditorServices(disposables);
    if (prepare) {
        instantiationService.invokeFunction(prepare, disposables);
    }
    const model = disposables.add(instantiateTextModel(instantiationService, lines.join('\n'), languageId));
    const editor = disposables.add(instantiateTestCodeEditor(instantiationService, model));
    const viewModel = editor.getViewModel()!;

    if (forceTokenization) {
        model.tokenization.forceTokenization(model.getLineCount());
    }

    viewModel.setSelections('tests', [selection]);

    const command = instantiationService.invokeFunction((accessor) =>
        commandFactory(accessor, viewModel.getSelection())
    );
    viewModel.executeCommand(command, 'tests');

    assert.deepStrictEqual(model.getLinesContent(), expectedLines);

    const actualSelection = viewModel.getSelection();
    assert.deepStrictEqual(actualSelection.toString(), expectedSelection.toString());

    disposables.dispose();
}

/**
 * Extract edit operations if command `command` were to execute on model `model`
 */
export function getEditOperation(model: ITextModel, command: ICommand): ISingleEditOperation[] {
    const operations: ISingleEditOperation[] = [];
    const editOperationBuilder: IEditOperationBuilder = {
        addEditOperation: (range: IRange, text: string, forceMoveMarkers: boolean = false) => {
            operations.push({ range: range, text: text, forceMoveMarkers: forceMoveMarkers });
        },

        addTrackedEditOperation: (range: IRange, text: string, forceMoveMarkers: boolean = false) => {
            operations.push({ range: range, text: text, forceMoveMarkers: forceMoveMarkers });
        },

        trackSelection: (_selection: ISelection) => {
            return '';
        }
    };
    command.getEditOperations(model, editOperationBuilder);
    return operations;
}
