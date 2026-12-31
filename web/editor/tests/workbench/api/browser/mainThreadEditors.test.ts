/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Event } from '@vswork/core/common/event.js';
import { DisposableStore, ImmortalReference, IReference } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IBulkEditService } from '@vswork/editor/browser/services/bulkEditService.js';
import { ICodeEditorService } from '@vswork/editor/browser/services/codeEditorService.js';
import { EditOperation, ISingleEditOperation } from '@vswork/editor/common/core/editOperation.js';
import { Position } from '@vswork/editor/common/core/position.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { ILanguageConfigurationService } from '@vswork/editor/common/languages/languageConfigurationRegistry.js';
import { EndOfLineSequence, ITextSnapshot } from '@vswork/editor/common/model.js';
import { IEditorWorkerService } from '@vswork/editor/common/services/editorWorker.js';
import { LanguageService } from '@vswork/editor/common/services/languageService.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ModelService } from '@vswork/editor/common/services/modelService.js';
import { IResolvedTextEditorModel, ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import { ITextResourcePropertiesService } from '@vswork/editor/common/services/textResourceConfiguration.js';
import { ITreeSitterLibraryService } from '@vswork/editor/common/services/treeSitter/treeSitterLibraryService.js';
import { TestCodeEditorService } from '@vswork/editor/tests/browser/editorTestServices.js';
import { createTestCodeEditor } from '@vswork/editor/tests/browser/testCodeEditor.js';
import { TestLanguageConfigurationService } from '@vswork/editor/tests/common/modes/testLanguageConfigurationService.js';
import { TestTreeSitterLibraryService } from '@vswork/editor/tests/common/services/testTreeSitterLibraryService.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { InstantiationService } from '@vswork/platform/instantiation/common/instantiationService.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { ILabelService } from '@vswork/platform/label/common/label.js';
import { ILogService, NullLogService } from '@vswork/platform/log/common/log.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { TestClipboardService } from '@vswork/platform/tests/clipboard/common/testClipboardService.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestDialogService } from '@vswork/platform/tests/dialogs/common/testDialogService.js';
import { TestNotificationService } from '@vswork/platform/tests/notification/common/testNotificationService.js';
import { TestThemeService } from '@vswork/platform/tests/theme/common/testThemeService.js';
import { IUndoRedoService } from '@vswork/platform/undoRedo/common/undoRedo.js';
import { UndoRedoService } from '@vswork/platform/undoRedo/common/undoRedoService.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { UriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentityService.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { MainThreadBulkEdits } from '../../../../../src/vs/workbench/api/browser/mainThreadBulkEdits.js';
import { MainThreadDocuments } from '../../../../../src/vs/workbench/api/browser/mainThreadDocuments.js';
import { MainThreadTextEditor } from '../../../../../src/vs/workbench/api/browser/mainThreadEditor.js';
import { IMainThreadEditorLocator, MainThreadTextEditors } from '../../../../../src/vs/workbench/api/browser/mainThreadEditors.js';
import { IWorkspaceTextEditDto } from '../../../../../src/vs/workbench/api/common/extHost.protocol.js';
import { BulkEditService } from '../../../../../src/vs/workbench/contrib/bulkEdit/browser/bulkEditService.js';
import { IEditorGroupsService } from '../../../../../src/vs/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../../../src/vs/workbench/services/editor/common/editorService.js';
import { IWorkbenchEnvironmentService } from '../../../../../src/vs/workbench/services/environment/common/environmentService.js';
import { SerializableObjectWithBuffers } from '../../../../../src/vs/workbench/services/extensions/common/proxyIdentifier.js';
import { IFilesConfigurationService } from '../../../../../src/vs/workbench/services/filesConfiguration/common/filesConfigurationService.js';
import { LabelService } from '../../../../../src/vs/workbench/services/label/common/labelService.js';
import { ILifecycleService } from '../../../../../src/vs/workbench/services/lifecycle/common/lifecycle.js';
import { IPaneCompositePartService } from '../../../../../src/vs/workbench/services/panecomposite/browser/panecomposite.js';
import { ITextFileService } from '../../../../../src/vs/workbench/services/textfile/common/textfiles.js';
import {
    ICopyOperation,
    ICreateFileOperation,
    ICreateOperation,
    IDeleteOperation,
    IMoveOperation,
    IWorkingCopyFileService
} from '../../../../../src/vs/workbench/services/workingCopy/common/workingCopyFileService.js';
import { IWorkingCopyService } from '../../../../../src/vs/workbench/services/workingCopy/common/workingCopyService.js';
import {
    TestEditorGroupsService,
    TestEditorService,
    TestEnvironmentService,
    TestLifecycleService,
    TestWorkingCopyService
} from '../../browser/workbenchTestServices.js';
import {
    TestContextService,
    TestFileService,
    TestTextResourcePropertiesService
} from '../../common/workbenchTestServices.js';
import { SingleProxyRPCProtocol } from '../common/testRPCProtocol.js';

suite('MainThreadEditors', () => {
    let disposables: DisposableStore;
    const existingResource = URI.parse('foo:existing');
    const resource = URI.parse('foo:bar');

    let modelService: IModelService;

    let bulkEdits: MainThreadBulkEdits;
    let editors: MainThreadTextEditors;
    let editorLocator: IMainThreadEditorLocator;
    let testEditor: MainThreadTextEditor;

    const movedResources = new Map<URI, URI>();
    const copiedResources = new Map<URI, URI>();
    const createdResources = new Set<URI>();
    const deletedResources = new Set<URI>();

    const editorId = 'testEditorId';

    setup(() => {
        disposables = new DisposableStore();

        movedResources.clear();
        copiedResources.clear();
        createdResources.clear();
        deletedResources.clear();

        const configService = new TestConfigurationService();
        const dialogService = new TestDialogService();
        const notificationService = new TestNotificationService();
        const undoRedoService = new UndoRedoService(dialogService, notificationService);
        const themeService = new TestThemeService();

        const services = new ServiceCollection();
        services.set(IBulkEditService, new SyncDescriptor(BulkEditService));
        services.set(ILabelService, new SyncDescriptor(LabelService));
        services.set(ILogService, new NullLogService());
        services.set(IWorkspaceContextService, new TestContextService());
        services.set(IEnvironmentService, TestEnvironmentService);
        services.set(IWorkbenchEnvironmentService, TestEnvironmentService);
        services.set(IConfigurationService, configService);
        services.set(IDialogService, dialogService);
        services.set(INotificationService, notificationService);
        services.set(IUndoRedoService, undoRedoService);
        services.set(ITextResourcePropertiesService, new SyncDescriptor(TestTextResourcePropertiesService));
        services.set(IModelService, new SyncDescriptor(ModelService));
        services.set(ICodeEditorService, new TestCodeEditorService(themeService));
        services.set(IFileService, new TestFileService());
        services.set(
            IFilesConfigurationService,
            new (class extends mock<IFilesConfigurationService>() {
                override onDidChangeReadonly = Event.None;
                override isReadonly() {
                    return false;
                }
            })()
        );
        services.set(IUriIdentityService, new SyncDescriptor(UriIdentityService));
        services.set(ITreeSitterLibraryService, new TestTreeSitterLibraryService());
        services.set(IEditorService, disposables.add(new TestEditorService()));
        services.set(ILifecycleService, new TestLifecycleService());
        services.set(IWorkingCopyService, new TestWorkingCopyService());
        services.set(IEditorGroupsService, new TestEditorGroupsService());
        services.set(IClipboardService, new TestClipboardService());
        services.set(
            ITextFileService,
            new (class extends mock<ITextFileService>() {
                override isDirty() {
                    return false;
                }
                override files = Object.assign(new (class extends mock<ITextFileService['files']>() {})(), {
                    onDidSave: Event.None,
                    onDidRevert: Event.None,
                    onDidChangeDirty: Event.None,
                    onDidChangeReadonly: Event.None,
                    onDidChangeEncoding: Event.None,
                    get: () => undefined
                });
                override untitled = Object.assign(new (class extends mock<ITextFileService['untitled']>() {})(), {
                    onDidChangeEncoding: Event.None
                });
                override create(operations: { resource: URI }[]) {
                    for (const o of operations) {
                        createdResources.add(o.resource);
                    }
                    return Promise.resolve(Object.create(null));
                }
                override getEncodedReadable(_resource: URI, _value?: string | ITextSnapshot) {
                    return Promise.resolve({ read: () => null });
                }
            })()
        );
        services.set(
            IWorkingCopyFileService,
            new (class extends mock<IWorkingCopyFileService>() {
                override onDidRunWorkingCopyFileOperation = Event.None;
                override createFolder(operations: ICreateOperation[]) {
                    return this.create(operations);
                }
                override create(operations: ICreateFileOperation[]) {
                    for (const operation of operations) {
                        createdResources.add(operation.resource);
                    }
                    return Promise.resolve(Object.create(null));
                }
                override move(operations: IMoveOperation[]) {
                    const { source, target } = operations[0].file;
                    movedResources.set(source, target);
                    return Promise.resolve(Object.create(null));
                }
                override copy(operations: ICopyOperation[]) {
                    const { source, target } = operations[0].file;
                    copiedResources.set(source, target);
                    return Promise.resolve(Object.create(null));
                }
                override delete(operations: IDeleteOperation[]) {
                    for (const operation of operations) {
                        deletedResources.add(operation.resource);
                    }
                    return Promise.resolve(undefined);
                }
            })()
        );
        services.set(
            ITextModelService,
            new (class extends mock<ITextModelService>() {
                override createModelReference(resource: URI): Promise<IReference<IResolvedTextEditorModel>> {
                    const textEditorModel = new (class extends mock<IResolvedTextEditorModel>() {
                        override textEditorModel = modelService.getModel(resource)!;
                    })();
                    textEditorModel.isReadonly = () => false;
                    return Promise.resolve(new ImmortalReference(textEditorModel));
                }
            })()
        );
        services.set(IEditorWorkerService, new (class extends mock<IEditorWorkerService>() {})());
        services.set(
            IPaneCompositePartService,
            new (class extends mock<IPaneCompositePartService>() implements IPaneCompositePartService {
                override onDidPaneCompositeOpen = Event.None;
                override onDidPaneCompositeClose = Event.None;
                override getActivePaneComposite() {
                    return undefined;
                }
            })()
        );

        services.set(ILanguageService, disposables.add(new LanguageService()));
        services.set(ILanguageConfigurationService, new TestLanguageConfigurationService());

        const instaService = new InstantiationService(services);

        bulkEdits = instaService.createInstance(MainThreadBulkEdits, SingleProxyRPCProtocol(null));
        const documents = instaService.createInstance(MainThreadDocuments, SingleProxyRPCProtocol(null));

        // Create editor locator
        editorLocator = {
            getEditor(id: string): MainThreadTextEditor | undefined {
                return id === editorId ? testEditor : undefined;
            },
            findTextEditorIdFor() {
                return undefined;
            },
            getIdOfCodeEditor() {
                return undefined;
            }
        };

        editors = instaService.createInstance(MainThreadTextEditors, editorLocator, SingleProxyRPCProtocol(null));
        modelService = instaService.invokeFunction((accessor) => accessor.get(IModelService));

        // Create a test code editor using the helper
        const model = modelService.createModel('Hello world!', null, existingResource);
        const testCodeEditor = disposables.add(createTestCodeEditor(model));

        testEditor = disposables.add(
            instaService.createInstance(
                MainThreadTextEditor,
                editorId,
                model,
                testCodeEditor,
                { onGainedFocus() {}, onLostFocus() {} },
                documents
            )
        );
    });

    teardown(() => {
        disposables.dispose();
    });

    ensureNoDisposablesAreLeakedInTestSuite();

    test(`applyWorkspaceEdit returns false if model is changed by user`, () => {
        const model = disposables.add(modelService.createModel('something', null, resource));

        const workspaceResourceEdit: IWorkspaceTextEditDto = {
            resource: resource,
            versionId: model.getVersionId(),
            textEdit: { text: 'asdfg', range: new Range(1, 1, 1, 1) }
        };

        // Act as if the user edited the model
        model.applyEdits([EditOperation.insert(new Position(0, 0), 'something')]);

        return bulkEdits
            .$tryApplyWorkspaceEdit(new SerializableObjectWithBuffers({ edits: [workspaceResourceEdit] }))
            .then((result) => {
                assert.strictEqual(result, false);
            });
    });

    test(`issue #54773: applyWorkspaceEdit checks model version in race situation`, () => {
        const model = disposables.add(modelService.createModel('something', null, resource));

        const workspaceResourceEdit1: IWorkspaceTextEditDto = {
            resource: resource,
            versionId: model.getVersionId(),
            textEdit: { text: 'asdfg', range: new Range(1, 1, 1, 1) }
        };
        const workspaceResourceEdit2: IWorkspaceTextEditDto = {
            resource: resource,
            versionId: model.getVersionId(),
            textEdit: { text: 'asdfg', range: new Range(1, 1, 1, 1) }
        };

        const p1 = bulkEdits
            .$tryApplyWorkspaceEdit(new SerializableObjectWithBuffers({ edits: [workspaceResourceEdit1] }))
            .then((result) => {
                // first edit request succeeds
                assert.strictEqual(result, true);
            });
        const p2 = bulkEdits
            .$tryApplyWorkspaceEdit(new SerializableObjectWithBuffers({ edits: [workspaceResourceEdit2] }))
            .then((result) => {
                // second edit request fails
                assert.strictEqual(result, false);
            });
        return Promise.all([p1, p2]);
    });

    test('applyWorkspaceEdit: noop eol edit keeps undo stack clean', async () => {
        const initialText = 'hello\nworld';
        const model = disposables.add(modelService.createModel(initialText, null, resource));
        const initialAlternativeVersionId = model.getAlternativeVersionId();

        const insertEdit: IWorkspaceTextEditDto = {
            resource: resource,
            versionId: model.getVersionId(),
            textEdit: { range: new Range(1, 6, 1, 6), text: '2' }
        };

        const insertResult = await bulkEdits.$tryApplyWorkspaceEdit(
            new SerializableObjectWithBuffers({ edits: [insertEdit] })
        );
        assert.strictEqual(insertResult, true);
        assert.strictEqual(model.getValue(), 'hello2\nworld');
        assert.notStrictEqual(model.getAlternativeVersionId(), initialAlternativeVersionId);

        const eolEdit: IWorkspaceTextEditDto = {
            resource: resource,
            versionId: model.getVersionId(),
            textEdit: { range: new Range(1, 1, 1, 1), text: '', eol: EndOfLineSequence.LF }
        };

        const eolResult = await bulkEdits.$tryApplyWorkspaceEdit(
            new SerializableObjectWithBuffers({ edits: [eolEdit] })
        );
        assert.strictEqual(eolResult, true);
        assert.strictEqual(model.getValue(), 'hello2\nworld');

        const undoResult = model.undo();
        if (undoResult) {
            await undoResult;
        }
        assert.strictEqual(model.getValue(), initialText);
        assert.strictEqual(model.getAlternativeVersionId(), initialAlternativeVersionId);
    });

    test(`applyWorkspaceEdit with only resource edit`, () => {
        return bulkEdits
            .$tryApplyWorkspaceEdit(
                new SerializableObjectWithBuffers({
                    edits: [
                        { oldResource: resource, newResource: resource, options: undefined },
                        { oldResource: undefined, newResource: resource, options: undefined },
                        { oldResource: resource, newResource: undefined, options: undefined }
                    ]
                })
            )
            .then((result) => {
                assert.strictEqual(result, true);
                assert.strictEqual(movedResources.get(resource), resource);
                assert.strictEqual(createdResources.has(resource), true);
                assert.strictEqual(deletedResources.has(resource), true);
            });
    });

    test('applyWorkspaceEdit can control undo/redo stack 1', async () => {
        const model = modelService.getModel(existingResource)!;

        const edit1: ISingleEditOperation = { range: new Range(1, 1, 1, 2), text: 'h', forceMoveMarkers: false };

        const applied1 = await editors.$tryApplyEdits(editorId, model.getVersionId(), [edit1], {
            undoStopBefore: false,
            undoStopAfter: false
        });
        assert.strictEqual(applied1, true);
        assert.strictEqual(model.getValue(), 'hello world!');

        const edit2: ISingleEditOperation = { range: new Range(1, 2, 1, 6), text: 'ELLO', forceMoveMarkers: false };

        const applied2 = await editors.$tryApplyEdits(editorId, model.getVersionId(), [edit2], {
            undoStopBefore: false,
            undoStopAfter: false
        });
        assert.strictEqual(applied2, true);
        assert.strictEqual(model.getValue(), 'hELLO world!');

        await model.undo();
        assert.strictEqual(model.getValue(), 'Hello world!');
    });

    test('applyWorkspaceEdit can control undo/redo stack 2', async () => {
        const model = modelService.getModel(existingResource)!;

        const edit1: ISingleEditOperation = { range: new Range(1, 1, 1, 2), text: 'h', forceMoveMarkers: false };

        const applied1 = await editors.$tryApplyEdits(editorId, model.getVersionId(), [edit1], {
            undoStopBefore: false,
            undoStopAfter: false
        });
        assert.strictEqual(applied1, true);
        assert.strictEqual(model.getValue(), 'hello world!');

        const edit2: ISingleEditOperation = { range: new Range(1, 2, 1, 6), text: 'ELLO', forceMoveMarkers: false };

        const applied2 = await editors.$tryApplyEdits(editorId, model.getVersionId(), [edit2], {
            undoStopBefore: true,
            undoStopAfter: false
        });
        assert.strictEqual(applied2, true);
        assert.strictEqual(model.getValue(), 'hELLO world!');

        await model.undo();
        assert.strictEqual(model.getValue(), 'hello world!');
    });

    test('bulk edit can coalesce consecutive single-document edits into one undo step', async () => {
        const model = modelService.createModel('', null, resource);
        try {
            const makeInsert = (col: number, text: string): IWorkspaceTextEditDto => ({
                resource,
                versionId: undefined,
                textEdit: { range: new Range(1, col, 1, col), text }
            });

            // First char starts an open undo element; next chars append to it
            assert.strictEqual(
                await bulkEdits.$tryApplyWorkspaceEdit(
                    new SerializableObjectWithBuffers({ edits: [makeInsert(1, 'h')] }),
                    undefined,
                    false,
                    true,
                    false
                ),
                true
            );
            assert.strictEqual(
                await bulkEdits.$tryApplyWorkspaceEdit(
                    new SerializableObjectWithBuffers({ edits: [makeInsert(2, 'i')] }),
                    undefined,
                    false,
                    false,
                    false
                ),
                true
            );
            assert.strictEqual(
                await bulkEdits.$tryApplyWorkspaceEdit(
                    new SerializableObjectWithBuffers({ edits: [makeInsert(3, '!')] }),
                    undefined,
                    false,
                    false,
                    true
                ),
                true
            );
            assert.strictEqual(model.getValue(), 'hi!');

            // One undo reverts all three edits together
            await model.undo();
            assert.strictEqual(model.getValue(), '');

            // One redo restores all three edits together
            await model.redo();
            assert.strictEqual(model.getValue(), 'hi!');
        } finally {
            model.dispose();
        }
    });

    test('bulk edit undoStopBefore: true breaks an open undo group', async () => {
        const model = modelService.createModel('', null, resource);
        try {
            const makeInsert = (col: number, text: string): IWorkspaceTextEditDto => ({
                resource,
                versionId: undefined,
                textEdit: { range: new Range(1, col, 1, col), text }
            });

            // Group 1: "hello"
            assert.strictEqual(
                await bulkEdits.$tryApplyWorkspaceEdit(
                    new SerializableObjectWithBuffers({ edits: [makeInsert(1, 'h')] }),
                    undefined,
                    false,
                    true,
                    false
                ),
                true
            );
            assert.strictEqual(
                await bulkEdits.$tryApplyWorkspaceEdit(
                    new SerializableObjectWithBuffers({ edits: [makeInsert(2, 'i')] }),
                    undefined,
                    false,
                    false,
                    false
                ),
                true
            );
            // Group 2: " there" starts a new undo step with undoStopBefore: true
            assert.strictEqual(
                await bulkEdits.$tryApplyWorkspaceEdit(
                    new SerializableObjectWithBuffers({ edits: [makeInsert(3, ' ')] }),
                    undefined,
                    false,
                    true,
                    false
                ),
                true
            );
            assert.strictEqual(
                await bulkEdits.$tryApplyWorkspaceEdit(
                    new SerializableObjectWithBuffers({ edits: [makeInsert(4, 'y')] }),
                    undefined,
                    false,
                    false,
                    false
                ),
                true
            );
            assert.strictEqual(
                await bulkEdits.$tryApplyWorkspaceEdit(
                    new SerializableObjectWithBuffers({ edits: [makeInsert(5, 'o')] }),
                    undefined,
                    false,
                    false,
                    false
                ),
                true
            );
            // Default bulk edit closes the open group and creates its own step
            assert.strictEqual(
                await bulkEdits.$tryApplyWorkspaceEdit(
                    new SerializableObjectWithBuffers({ edits: [makeInsert(6, '!')] })
                ),
                true
            );
            assert.strictEqual(model.getValue(), 'hi yo!');

            await model.undo();
            assert.strictEqual(model.getValue(), 'hi yo');
            await model.undo();
            assert.strictEqual(model.getValue(), 'hi');
            await model.undo();
            assert.strictEqual(model.getValue(), '');
        } finally {
            model.dispose();
        }
    });

    test('bulk edit sequence applies steps atomically with per-step undo stops', async () => {
        const model = modelService.createModel('', null, resource);
        try {
            const makeInsert = (col: number, text: string, versionId?: number): IWorkspaceTextEditDto => ({
                resource,
                versionId,
                textEdit: { range: new Range(1, col, 1, col), text }
            });

            // Seed an open undo element "hell"
            assert.strictEqual(
                await bulkEdits.$tryApplyWorkspaceEdit(
                    new SerializableObjectWithBuffers({ edits: [makeInsert(1, 'hell', model.getVersionId())] }),
                    undefined,
                    false,
                    true,
                    false
                ),
                true
            );
            assert.strictEqual(model.getValue(), 'hell');

            // Atomically append "o" (coalescing with "hell"), " world" (new undo step), and "!" (isolated step)
            const applied = await bulkEdits.$tryApplyWorkspaceEditSequence(
                new SerializableObjectWithBuffers([
                    {
                        edit: { edits: [makeInsert(5, 'o', model.getVersionId())] },
                        undoStopBefore: false,
                        undoStopAfter: false
                    },
                    { edit: { edits: [makeInsert(6, ' world')] }, undoStopBefore: true, undoStopAfter: false },
                    { edit: { edits: [makeInsert(12, '!')] }, undoStopBefore: true, undoStopAfter: true }
                ])
            );
            assert.strictEqual(applied, true);
            assert.strictEqual(model.getValue(), 'hello world!');

            await model.undo();
            assert.strictEqual(model.getValue(), 'hello world');
            await model.undo();
            assert.strictEqual(model.getValue(), 'hello');
            await model.undo();
            assert.strictEqual(model.getValue(), '');
        } finally {
            model.dispose();
        }
    });

    test('bulk edit sequence rejects atomically without partial writes on version mismatch', async () => {
        const model = modelService.createModel('hell', null, resource);
        try {
            const staleVersion = model.getVersionId();
            // Competing edit bumps version
            model.pushEditOperations(null, [{ range: new Range(1, 1, 1, 1), text: '# ' }], () => null);
            assert.strictEqual(model.getValue(), '# hell');

            const applied = await bulkEdits.$tryApplyWorkspaceEditSequence(
                new SerializableObjectWithBuffers([
                    {
                        edit: {
                            edits: [
                                {
                                    resource,
                                    versionId: staleVersion,
                                    textEdit: { range: new Range(1, 5, 1, 5), text: 'o' }
                                }
                            ]
                        },
                        undoStopBefore: false,
                        undoStopAfter: false
                    },
                    {
                        edit: {
                            edits: [
                                {
                                    resource,
                                    versionId: undefined,
                                    textEdit: { range: new Range(1, 6, 1, 6), text: ' world' }
                                }
                            ]
                        },
                        undoStopBefore: true,
                        undoStopAfter: false
                    }
                ])
            );
            assert.strictEqual(applied, false);
            // Neither step was applied
            assert.strictEqual(model.getValue(), '# hell');
        } finally {
            model.dispose();
        }
    });
});
