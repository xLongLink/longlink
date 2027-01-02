/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Event } from '@/base/common/event.js';
import { DisposableStore } from '@/base/common/lifecycle.js';
import { ensureNoDisposablesAreLeakedInTestSuite, toResource } from '@web/tests/editor/core/common/utils.js';
import { IAccessibilitySignalService } from '@/platform/accessibilitySignal/browser/accessibilitySignalService.js';
import { IConfigurationService } from '@/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@/platform/contextkey/common/contextkey.js';
import { TestConfigurationService } from '@web/tests/editor/platform/configuration/common/testConfigurationService.js';
import { MockContextKeyService } from '@web/tests/editor/platform/keybinding/common/mockKeybindingService.js';
import { TestWorkspace } from '@web/tests/editor/platform/workspace/common/testWorkspace.js';
import { UriIdentityService } from '@/platform/uriIdentity/common/uriIdentityService.js';

import { EditorAutoSave } from '@/workbench/browser/parts/editor/editorAutoSave.js';
import { DEFAULT_EDITOR_ASSOCIATION } from '@/workbench/common/editor.js';
import { EditorService } from '@/workbench/services/editor/browser/editorService.js';
import { IEditorGroupsService } from '@/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService } from '@/workbench/services/editor/common/editorService.js';
import { IFilesConfigurationService } from '@/workbench/services/filesConfiguration/common/filesConfigurationService.js';
import { TextFileEditorModelManager } from '@/workbench/services/textfile/common/textFileEditorModelManager.js';
import { ITextFileEditorModel } from '@/workbench/services/textfile/common/textfiles.js';
import {
    createEditorPart,
    registerTestFileEditor,
    TestEnvironmentService,
    TestFilesConfigurationService,
    TestServiceAccessor,
    TestTextResourceConfigurationService,
    workbenchInstantiationService
} from '@web/tests/editor/workbench/browser/workbenchTestServices.js';
import { TestContextService, TestFileService, TestMarkerService } from '@web/tests/editor/workbench/common/workbenchTestServices.js';

suite('EditorAutoSave', () => {
    const disposables = new DisposableStore();

    setup(() => {
        disposables.add(registerTestFileEditor());
    });

    teardown(() => {
        disposables.clear();
    });

    async function createEditorAutoSave(autoSaveConfig: object): Promise<TestServiceAccessor> {
        const instantiationService = workbenchInstantiationService(undefined, disposables);

        const configurationService = new TestConfigurationService();
        void configurationService.setUserConfiguration('files', autoSaveConfig);
        instantiationService.stub(IConfigurationService, configurationService);
        instantiationService.stub(IAccessibilitySignalService, {
            playSignal: async () => {},
            isSoundEnabled(_signal: unknown) {
                return false;
            }
        });
        instantiationService.stub(
            IFilesConfigurationService,
            disposables.add(
                new TestFilesConfigurationService(
                    <IContextKeyService>instantiationService.createInstance(MockContextKeyService),
                    configurationService,
                    new TestContextService(TestWorkspace),
                    TestEnvironmentService,
                    disposables.add(new UriIdentityService(disposables.add(new TestFileService()))),
                    disposables.add(new TestFileService()),
                    new TestMarkerService(),
                    new TestTextResourceConfigurationService(configurationService)
                )
            )
        );

        const part = await createEditorPart(instantiationService, disposables);
        instantiationService.stub(IEditorGroupsService, part);

        const editorService: EditorService = disposables.add(
            instantiationService.createInstance(EditorService, undefined)
        );
        instantiationService.stub(IEditorService, editorService);

        const accessor = instantiationService.createInstance(TestServiceAccessor);
        disposables.add(<TextFileEditorModelManager>accessor.textFileService.files);

        disposables.add(instantiationService.createInstance(EditorAutoSave));

        return accessor;
    }

    test('editor auto saves after short delay if configured', async function () {
        const accessor = await createEditorAutoSave({ autoSave: 'afterDelay', autoSaveDelay: 1 });

        const resource = toResource.call(this, '/path/index.txt');

        const model: ITextFileEditorModel = disposables.add(await accessor.textFileService.files.resolve(resource));
        model.textEditorModel?.setValue('Super Good');

        assert.ok(model.isDirty());

        await awaitModelSaved(model);

        assert.strictEqual(model.isDirty(), false);
    });

    test('editor auto saves on focus change if configured', async function () {
        const accessor = await createEditorAutoSave({ autoSave: 'onFocusChange' });

        const resource = toResource.call(this, '/path/index.txt');
        await accessor.editorService.openEditor({ resource, options: { override: DEFAULT_EDITOR_ASSOCIATION.id } });

        const model: ITextFileEditorModel = disposables.add(await accessor.textFileService.files.resolve(resource));
        model.textEditorModel?.setValue('Super Good');

        assert.ok(model.isDirty());

        const editorPane = await accessor.editorService.openEditor({
            resource: toResource.call(this, '/path/index_other.txt')
        });

        await awaitModelSaved(model);

        assert.strictEqual(model.isDirty(), false);

        await editorPane?.group.closeAllEditors();
    });

    function awaitModelSaved(model: ITextFileEditorModel): Promise<void> {
        return Event.toPromise(Event.once(model.onDidChangeDirty));
    }

    ensureNoDisposablesAreLeakedInTestSuite();
});
