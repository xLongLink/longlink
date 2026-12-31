/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { DeferredPromise } from '@vswork/core/common/async.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { ensureNoDisposablesAreLeakedInTestSuite, toResource } from '@vswork/core/tests/common/utils.js';
import { Selection } from '@vswork/editor/common/core/selection.js';
import { IEditorOptions } from '@vswork/platform/editor/common/editor.js';

import { TextEditorPaneSelection } from '../../../../../../src/vs/workbench/browser/parts/editor/textEditor.js';
import {
    EditorPaneSelectionChangeReason,
    EditorPaneSelectionCompareResult,
    IEditorPaneSelectionChangeEvent,
    isEditorPaneWithSelection
} from '../../../../../../src/vs/workbench/common/editor.js';
import { EditorService } from '../../../../../../src/vs/workbench/services/editor/browser/editorService.js';
import { IEditorGroupsService } from '../../../../../../src/vs/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../../../../src/vs/workbench/services/editor/common/editorService.js';
import { IResolvedTextFileEditorModel } from '../../../../../../src/vs/workbench/services/textfile/common/textfiles.js';
import {
    createEditorPart,
    registerTestFileEditor,
    TestServiceAccessor,
    TestTextFileEditor,
    workbenchInstantiationService
} from '../../workbenchTestServices.js';

suite('TextEditorPane', () => {
    const disposables = new DisposableStore();

    setup(() => {
        disposables.add(registerTestFileEditor());
    });

    teardown(() => {
        disposables.clear();
    });

    async function createServices(): Promise<TestServiceAccessor> {
        const instantiationService = workbenchInstantiationService(undefined, disposables);

        const part = await createEditorPart(instantiationService, disposables);
        instantiationService.stub(IEditorGroupsService, part);

        const editorService = disposables.add(instantiationService.createInstance(EditorService, undefined));
        instantiationService.stub(IEditorService, editorService);

        return instantiationService.createInstance(TestServiceAccessor);
    }

    test('editor pane selection', async function () {
        const accessor = await createServices();

        const resource = toResource.call(this, '/path/index.txt');
        let pane = (await accessor.editorService.openEditor({ resource })) as TestTextFileEditor;

        assert.ok(pane && isEditorPaneWithSelection(pane));

        const onDidFireSelectionEventOfEditType = new DeferredPromise<IEditorPaneSelectionChangeEvent>();
        disposables.add(
            pane.onDidChangeSelection((e) => {
                if (e.reason === EditorPaneSelectionChangeReason.EDIT) {
                    void onDidFireSelectionEventOfEditType.complete(e);
                }
            })
        );

        // Changing model reports selection change
        // of EDIT kind

        const model = disposables.add(
            (await accessor.textFileService.files.resolve(resource)) as IResolvedTextFileEditorModel
        );
        model.textEditorModel.setValue('Hello World');

        const event = await onDidFireSelectionEventOfEditType.p;
        assert.strictEqual(event.reason, EditorPaneSelectionChangeReason.EDIT);

        // getSelection() works and can be restored
        //
        // Note: this is a bit bogus because in tests our code editors have
        //       no view and no cursor can be set as such. So the selection
        //       will always report for the first line and column.

        pane.setSelection(new Selection(1, 1, 1, 1), EditorPaneSelectionChangeReason.USER);
        const selection = pane.getSelection();
        assert.ok(selection);
        await pane.group.closeAllEditors();
        const options = selection.restore({});
        pane = (await accessor.editorService.openEditor({ resource, options })) as TestTextFileEditor;

        assert.ok(pane && isEditorPaneWithSelection(pane));

        const newSelection = pane.getSelection();
        assert.ok(newSelection);
        assert.strictEqual(newSelection.compare(selection), EditorPaneSelectionCompareResult.IDENTICAL);

        await model.revert();
        await pane.group.closeAllEditors();
    });

    test('TextEditorPaneSelection', function () {
        const sel1 = new TextEditorPaneSelection(new Selection(1, 1, 2, 2));
        const sel2 = new TextEditorPaneSelection(new Selection(5, 5, 6, 6));
        const sel3 = new TextEditorPaneSelection(new Selection(50, 50, 60, 60));
        const sel4 = {
            compare: () => {
                throw new Error();
            },
            restore: (options: IEditorOptions) => options
        };

        assert.strictEqual(sel1.compare(sel1), EditorPaneSelectionCompareResult.IDENTICAL);
        assert.strictEqual(sel1.compare(sel2), EditorPaneSelectionCompareResult.SIMILAR);
        assert.strictEqual(sel1.compare(sel3), EditorPaneSelectionCompareResult.DIFFERENT);
        assert.strictEqual(sel1.compare(sel4), EditorPaneSelectionCompareResult.DIFFERENT);
    });

    ensureNoDisposablesAreLeakedInTestSuite();
});
