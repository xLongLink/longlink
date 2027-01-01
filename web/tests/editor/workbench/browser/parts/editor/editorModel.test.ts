/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Mimes } from '@/vs/base/common/mime.js';
import { URI } from '@/vs/base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/tests/editor/core/common/utils.js';
import { ILanguageService } from '@/vs/editor/common/languages/language.js';
import { ILanguageConfigurationService } from '@/vs/editor/common/languages/languageConfigurationRegistry.js';
import { ITextBufferFactory } from '@/vs/editor/common/model.js';
import { createTextBufferFactory } from '@/vs/editor/common/model/textModel.js';
import { LanguageService } from '@/vs/editor/common/services/languageService.js';
import { IModelService } from '@/vs/editor/common/services/model.js';
import { ModelService } from '@/vs/editor/common/services/modelService.js';
import { ITextResourcePropertiesService } from '@/vs/editor/common/services/textResourceConfiguration.js';
import { ITreeSitterLibraryService } from '@/vs/editor/common/services/treeSitter/treeSitterLibraryService.js';
import { TestLanguageConfigurationService } from '@web/tests/editor/editor/common/modes/testLanguageConfigurationService.js';
import { TestTreeSitterLibraryService } from '@web/tests/editor/editor/common/services/testTreeSitterLibraryService.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { IDialogService } from '@/vs/platform/dialogs/common/dialogs.js';
import { INotificationService } from '@/vs/platform/notification/common/notification.js';
import { IStorageService } from '@/vs/platform/storage/common/storage.js';
import { TestAccessibilityService } from '@web/tests/editor/platform/accessibility/common/testAccessibilityService.js';
import { TestConfigurationService } from '@web/tests/editor/platform/configuration/common/testConfigurationService.js';
import { TestDialogService } from '@web/tests/editor/platform/dialogs/common/testDialogService.js';
import { TestInstantiationService } from '@web/tests/editor/platform/instantiation/common/instantiationServiceMock.js';
import { TestNotificationService } from '@web/tests/editor/platform/notification/common/testNotificationService.js';
import { TestThemeService } from '@web/tests/editor/platform/theme/common/testThemeService.js';
import { IThemeService } from '@/vs/platform/theme/common/themeService.js';
import { IUndoRedoService } from '@/vs/platform/undoRedo/common/undoRedo.js';
import { UndoRedoService } from '@/vs/platform/undoRedo/common/undoRedoService.js';

import { EditorModel } from '@/vs/workbench/common/editor/editorModel.js';
import { BaseTextEditorModel } from '@/vs/workbench/common/editor/textEditorModel.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { LanguageDetectionService } from '@/vs/workbench/services/languageDetection/browser/languageDetectionWorkerServiceImpl.js';
import { TestStorageService, TestTextResourcePropertiesService } from '@web/tests/editor/workbench/common/workbenchTestServices.js';
import { TestEditorService, TestEnvironmentService } from '@web/tests/editor/workbench/browser/workbenchTestServices.js';

suite('EditorModel', () => {
    class MyEditorModel extends EditorModel {}
    class MyTextEditorModel extends BaseTextEditorModel {
        testCreateTextEditorModel(value: ITextBufferFactory, resource?: URI, preferredLanguageId?: string) {
            return super.createTextEditorModel(value, resource, preferredLanguageId);
        }

        override isReadonly(): boolean {
            return false;
        }
    }

    function stubModelService(instantiationService: TestInstantiationService): IModelService {
        const dialogService = new TestDialogService();
        const notificationService = new TestNotificationService();
        const undoRedoService = new UndoRedoService(dialogService, notificationService);
        instantiationService.stub(IWorkbenchEnvironmentService, TestEnvironmentService);
        instantiationService.stub(IConfigurationService, new TestConfigurationService());
        instantiationService.stub(
            ITextResourcePropertiesService,
            new TestTextResourcePropertiesService(instantiationService.get(IConfigurationService))
        );
        instantiationService.stub(IDialogService, dialogService);
        instantiationService.stub(INotificationService, notificationService);
        instantiationService.stub(IUndoRedoService, undoRedoService);
        instantiationService.stub(IEditorService, disposables.add(new TestEditorService()));
        instantiationService.stub(IThemeService, new TestThemeService());
        instantiationService.stub(
            ILanguageConfigurationService,
            disposables.add(new TestLanguageConfigurationService())
        );
        instantiationService.stub(IStorageService, disposables.add(new TestStorageService()));
        instantiationService.stub(ITreeSitterLibraryService, new TestTreeSitterLibraryService());

        return disposables.add(instantiationService.createInstance(ModelService));
    }

    let instantiationService: TestInstantiationService;
    let languageService: ILanguageService;

    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    setup(() => {
        instantiationService = disposables.add(new TestInstantiationService());
        languageService = instantiationService.stub(ILanguageService, LanguageService);
    });

    test('basics', async () => {
        let counter = 0;

        const model = disposables.add(new MyEditorModel());

        disposables.add(
            model.onWillDispose(() => {
                assert(true);
                counter++;
            })
        );

        await model.resolve();
        assert.strictEqual(model.isDisposed(), false);
        assert.strictEqual(model.isResolved(), true);
        model.dispose();
        assert.strictEqual(counter, 1);
        assert.strictEqual(model.isDisposed(), true);
    });

    test('BaseTextEditorModel', async () => {
        const modelService = stubModelService(instantiationService);

        const model = disposables.add(
            new MyTextEditorModel(
                modelService,
                languageService,
                disposables.add(instantiationService.createInstance(LanguageDetectionService)),
                instantiationService.createInstance(TestAccessibilityService)
            )
        );
        await model.resolve();

        disposables.add(model.testCreateTextEditorModel(createTextBufferFactory('foo'), null!, Mimes.text));
        assert.strictEqual(model.isResolved(), true);
    });
});
