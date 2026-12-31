/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Mimes } from '@vswork/core/common/mime.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { ILanguageConfigurationService } from '@vswork/editor/common/languages/languageConfigurationRegistry.js';
import { ITextBufferFactory } from '@vswork/editor/common/model.js';
import { createTextBufferFactory } from '@vswork/editor/common/model/textModel.js';
import { LanguageService } from '@vswork/editor/common/services/languageService.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ModelService } from '@vswork/editor/common/services/modelService.js';
import { ITextResourcePropertiesService } from '@vswork/editor/common/services/textResourceConfiguration.js';
import { ITreeSitterLibraryService } from '@vswork/editor/common/services/treeSitter/treeSitterLibraryService.js';
import { TestLanguageConfigurationService } from '@vswork/editor/tests/common/modes/testLanguageConfigurationService.js';
import { TestTreeSitterLibraryService } from '@vswork/editor/tests/common/services/testTreeSitterLibraryService.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { TestAccessibilityService } from '@vswork/platform/tests/accessibility/common/testAccessibilityService.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestDialogService } from '@vswork/platform/tests/dialogs/common/testDialogService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { TestNotificationService } from '@vswork/platform/tests/notification/common/testNotificationService.js';
import { TestThemeService } from '@vswork/platform/tests/theme/common/testThemeService.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import { IUndoRedoService } from '@vswork/platform/undoRedo/common/undoRedo.js';
import { UndoRedoService } from '@vswork/platform/undoRedo/common/undoRedoService.js';

import { EditorModel } from '../../../../../../src/vs/workbench/common/editor/editorModel.js';
import { BaseTextEditorModel } from '../../../../../../src/vs/workbench/common/editor/textEditorModel.js';
import { IEditorService } from '../../../../../../src/vs/workbench/services/editor/common/editorService.js';
import { IWorkbenchEnvironmentService } from '../../../../../../src/vs/workbench/services/environment/common/environmentService.js';
import { LanguageDetectionService } from '../../../../../../src/vs/workbench/services/languageDetection/browser/languageDetectionWorkerServiceImpl.js';
import { TestStorageService, TestTextResourcePropertiesService } from '../../../common/workbenchTestServices.js';
import { TestEditorService, TestEnvironmentService } from '../../workbenchTestServices.js';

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
