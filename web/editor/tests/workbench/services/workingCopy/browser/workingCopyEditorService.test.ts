/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { EditorService } from '../../../../../../src/vs/workbench/services/editor/browser/editorService.js';
import { IEditorGroupsService } from '../../../../../../src/vs/workbench/services/editor/common/editorGroupsService.js';
import { UntitledTextEditorInput } from '../../../../../../src/vs/workbench/services/untitled/common/untitledTextEditorInput.js';
import {
    IWorkingCopyEditorHandler,
    WorkingCopyEditorService
} from '../../../../../../src/vs/workbench/services/workingCopy/common/workingCopyEditorService.js';
import {
    createEditorPart,
    registerTestResourceEditor,
    TestEditorService,
    TestServiceAccessor,
    workbenchInstantiationService
} from '../../../browser/workbenchTestServices.js';
import { TestWorkingCopy } from '../../../common/workbenchTestServices.js';

suite('WorkingCopyEditorService', () => {
    const disposables = new DisposableStore();

    setup(() => {
        disposables.add(registerTestResourceEditor());
    });

    teardown(() => {
        disposables.clear();
    });

    test('registry - basics', () => {
        const service = disposables.add(new WorkingCopyEditorService(disposables.add(new TestEditorService())));

        let handlerEvent: IWorkingCopyEditorHandler | undefined = undefined;
        disposables.add(
            service.onDidRegisterHandler((handler) => {
                handlerEvent = handler;
            })
        );

        const editorHandler: IWorkingCopyEditorHandler = {
            handles: (_workingCopy) => false,
            isOpen: () => false,
            createEditor: (_workingCopy) => {
                throw new Error();
            }
        };

        disposables.add(service.registerHandler(editorHandler));

        assert.strictEqual(handlerEvent, editorHandler);
    });

    test('findEditor', async () => {
        const disposables = new DisposableStore();

        const instantiationService = workbenchInstantiationService(undefined, disposables);
        const part = await createEditorPart(instantiationService, disposables);
        instantiationService.stub(IEditorGroupsService, part);

        const editorService = disposables.add(instantiationService.createInstance(EditorService, undefined));
        const accessor = instantiationService.createInstance(TestServiceAccessor);

        const service = disposables.add(new WorkingCopyEditorService(editorService));

        const resource = URI.parse('custom://some/folder/custom.txt');
        const testWorkingCopy = disposables.add(new TestWorkingCopy(resource, false, 'testWorkingCopyTypeId1'));

        assert.strictEqual(service.findEditor(testWorkingCopy), undefined);

        const editorHandler: IWorkingCopyEditorHandler = {
            handles: (workingCopy) => workingCopy === testWorkingCopy,
            isOpen: (workingCopy, _editor) => workingCopy === testWorkingCopy,
            createEditor: (_workingCopy) => {
                throw new Error();
            }
        };

        disposables.add(service.registerHandler(editorHandler));

        const editor1 = disposables.add(
            instantiationService.createInstance(
                UntitledTextEditorInput,
                accessor.untitledTextEditorService.create({ initialValue: 'foo' })
            )
        );
        const editor2 = disposables.add(
            instantiationService.createInstance(
                UntitledTextEditorInput,
                accessor.untitledTextEditorService.create({ initialValue: 'foo' })
            )
        );

        await editorService.openEditors([{ editor: editor1 }, { editor: editor2 }]);

        assert.ok(service.findEditor(testWorkingCopy));

        disposables.dispose();
    });

    ensureNoDisposablesAreLeakedInTestSuite();
});
