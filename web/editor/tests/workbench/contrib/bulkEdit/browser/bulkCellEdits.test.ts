/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IProgress } from '@vswork/platform/progress/common/progress.js';
import { UndoRedoGroup, UndoRedoSource } from '@vswork/platform/undoRedo/common/undoRedo.js';

import { BulkCellEdits, ResourceNotebookCellEdit } from '../../../../../../src/vs/workbench/contrib/bulkEdit/browser/bulkCellEdits.js';
import { NotebookTextModel } from '../../../../../../src/vs/workbench/contrib/notebook/common/model/notebookTextModel.js';
import {
    CellEditType,
    CellUri,
    IResolvedNotebookEditorModel
} from '../../../../../../src/vs/workbench/contrib/notebook/common/notebookCommon.js';
import { INotebookEditorModelResolverService } from '../../../../../../src/vs/workbench/contrib/notebook/common/notebookEditorModelResolverService.js';
import { TestEditorService } from '../../../browser/workbenchTestServices.js';

suite('BulkCellEdits', function () {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    async function runTest(inputUri: URI, resolveUri: URI) {
        const progress: IProgress<void> = { report: (_) => {} };
        const editorService = store.add(new TestEditorService());

        const notebook = upcastPartial<NotebookTextModel>({
            uri: URI.file('/project/notebook.ipynb'),
            applyEdits: () => true
        });
        const notebookEditorModel = upcastPartial<IResolvedNotebookEditorModel>({ notebook, isReadonly: () => false });
        let resolved: URI | undefined;
        const notebookService = upcastPartial<INotebookEditorModelResolverService>({
            resolve: (resource) => {
                if (URI.isUri(resource)) resolved = resource;
                return Promise.resolve({ object: notebookEditorModel, dispose: () => {} });
            }
        });

        const edits = [
            new ResourceNotebookCellEdit(inputUri, { index: 0, count: 1, editType: CellEditType.Replace, cells: [] })
        ];
        const bce = new BulkCellEdits(
            new UndoRedoGroup(),
            new UndoRedoSource(),
            progress,
            CancellationToken.None,
            edits,
            editorService,
            notebookService
        );
        await bce.apply();

        assert.strictEqual(resolved?.toString(), resolveUri.toString());
    }

    const notebookUri = URI.file('/foo/bar.ipynb');
    test('works with notebook URI', async () => {
        await runTest(notebookUri, notebookUri);
    });

    test('maps cell URI to notebook URI', async () => {
        await runTest(CellUri.generate(notebookUri, 5), notebookUri);
    });

    test('throws for invalid cell URI', async () => {
        const badCellUri = CellUri.generate(notebookUri, 5).with({ fragment: '' });
        await assert.rejects(async () => await runTest(badCellUri, notebookUri));
    });
});
