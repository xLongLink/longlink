/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { bufferToStream, VSBuffer, VSBufferReadableStream } from '@vswork/core/common/buffer.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { Mimes } from '@vswork/core/common/mime.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ExtensionIdentifier } from '@vswork/platform/extensions/common/extensions.js';
import { IFileStatWithMetadata } from '@vswork/platform/files/common/files.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { NotebookTextModel } from '../../../../../../src/vs/workbench/contrib/notebook/common/model/notebookTextModel.js';
import {
    CellKind,
    IOutputDto,
    NotebookData,
    NotebookSetting,
    TransientOptions
} from '../../../../../../src/vs/workbench/contrib/notebook/common/notebookCommon.js';
import { NotebookFileWorkingCopyModel } from '../../../../../../src/vs/workbench/contrib/notebook/common/notebookEditorModel.js';
import {
    INotebookSerializer,
    INotebookService,
    SimpleNotebookProviderInfo
} from '../../../../../../src/vs/workbench/contrib/notebook/common/notebookService.js';
import { SnapshotContext } from '../../../../../../src/vs/workbench/services/workingCopy/common/fileWorkingCopy.js';
import { setupInstantiationService } from './testNotebookEditor.js';

suite('NotebookFileWorkingCopyModel', function () {
    let disposables: DisposableStore;
    let instantiationService: TestInstantiationService;
    const configurationService = new TestConfigurationService();
    const telemetryService = new (class extends mock<ITelemetryService>() {
        override publicLogError2() {}
    })();
    const logservice = new (class extends mock<ILogService>() {})();

    teardown(() => disposables.dispose());

    ensureNoDisposablesAreLeakedInTestSuite();

    setup(() => {
        disposables = new DisposableStore();
        instantiationService = setupInstantiationService(disposables);
    });

    test('no transient output is send to serializer', async function () {
        const notebook = instantiationService.createInstance(
            NotebookTextModel,
            'notebook',
            URI.file('test'),
            [
                {
                    cellKind: CellKind.Code,
                    language: 'foo',
                    mime: 'foo',
                    source: 'foo',
                    outputs: [
                        { outputId: 'id', outputs: [{ mime: Mimes.text, data: VSBuffer.fromString('Hello Out') }] }
                    ]
                }
            ],
            {},
            {
                transientCellMetadata: {},
                transientDocumentMetadata: {},
                cellContentMetadata: {},
                transientOutputs: false
            }
        );

        {
            // transient output
            let callCount = 0;
            const model = disposables.add(
                new NotebookFileWorkingCopyModel(
                    notebook,
                    mockNotebookService(
                        notebook,
                        new (class extends mock<INotebookSerializer>() {
                            override options: TransientOptions = {
                                transientOutputs: true,
                                transientCellMetadata: {},
                                transientDocumentMetadata: {},
                                cellContentMetadata: {}
                            };
                            override notebookToData(notebook: NotebookData) {
                                return asPromise(() => {
                                    callCount += 1;
                                    assert.strictEqual(notebook.cells.length, 1);
                                    assert.strictEqual(notebook.cells[0].outputs.length, 0);
                                    return VSBuffer.fromString('');
                                });
                            }
                        })()
                    ),
                    configurationService,
                    telemetryService,
                    logservice
                )
            );

            await model.snapshot(SnapshotContext.Save, CancellationToken.None);
            assert.strictEqual(callCount, 1);
        }

        {
            // NOT transient output
            let callCount = 0;
            const model = disposables.add(
                new NotebookFileWorkingCopyModel(
                    notebook,
                    mockNotebookService(
                        notebook,
                        new (class extends mock<INotebookSerializer>() {
                            override options: TransientOptions = {
                                transientOutputs: false,
                                transientCellMetadata: {},
                                transientDocumentMetadata: {},
                                cellContentMetadata: {}
                            };
                            override notebookToData(notebook: NotebookData) {
                                return asPromise(() => {
                                    callCount += 1;
                                    assert.strictEqual(notebook.cells.length, 1);
                                    assert.strictEqual(notebook.cells[0].outputs.length, 1);
                                    return VSBuffer.fromString('');
                                });
                            }
                        })()
                    ),
                    configurationService,
                    telemetryService,
                    logservice
                )
            );
            await model.snapshot(SnapshotContext.Save, CancellationToken.None);
            assert.strictEqual(callCount, 1);
        }
    });

    test('no transient metadata is send to serializer', async function () {
        const notebook = instantiationService.createInstance(
            NotebookTextModel,
            'notebook',
            URI.file('test'),
            [{ cellKind: CellKind.Code, language: 'foo', mime: 'foo', source: 'foo', outputs: [] }],
            { foo: 123, bar: 456 },
            {
                transientCellMetadata: {},
                transientDocumentMetadata: {},
                cellContentMetadata: {},
                transientOutputs: false
            }
        );

        disposables.add(notebook);

        {
            // transient
            let callCount = 0;
            const model = disposables.add(
                new NotebookFileWorkingCopyModel(
                    notebook,
                    mockNotebookService(
                        notebook,
                        new (class extends mock<INotebookSerializer>() {
                            override options: TransientOptions = {
                                transientOutputs: true,
                                transientCellMetadata: {},
                                transientDocumentMetadata: { bar: true },
                                cellContentMetadata: {}
                            };
                            override notebookToData(notebook: NotebookData) {
                                return asPromise(() => {
                                    callCount += 1;
                                    assert.strictEqual(notebook.metadata.foo, 123);
                                    assert.strictEqual(notebook.metadata.bar, undefined);
                                    return VSBuffer.fromString('');
                                });
                            }
                        })()
                    ),
                    configurationService,
                    telemetryService,
                    logservice
                )
            );

            await model.snapshot(SnapshotContext.Save, CancellationToken.None);
            assert.strictEqual(callCount, 1);
        }

        {
            // NOT transient
            let callCount = 0;
            const model = disposables.add(
                new NotebookFileWorkingCopyModel(
                    notebook,
                    mockNotebookService(
                        notebook,
                        new (class extends mock<INotebookSerializer>() {
                            override options: TransientOptions = {
                                transientOutputs: false,
                                transientCellMetadata: {},
                                transientDocumentMetadata: {},
                                cellContentMetadata: {}
                            };
                            override notebookToData(notebook: NotebookData) {
                                return asPromise(() => {
                                    callCount += 1;
                                    assert.strictEqual(notebook.metadata.foo, 123);
                                    assert.strictEqual(notebook.metadata.bar, 456);
                                    return VSBuffer.fromString('');
                                });
                            }
                        })()
                    ),
                    configurationService,
                    telemetryService,
                    logservice
                )
            );
            await model.snapshot(SnapshotContext.Save, CancellationToken.None);
            assert.strictEqual(callCount, 1);
        }
    });

    test('no transient cell metadata is send to serializer', async function () {
        const notebook = instantiationService.createInstance(
            NotebookTextModel,
            'notebook',
            URI.file('test'),
            [
                {
                    cellKind: CellKind.Code,
                    language: 'foo',
                    mime: 'foo',
                    source: 'foo',
                    outputs: [],
                    metadata: { foo: 123, bar: 456 }
                }
            ],
            {},
            {
                transientCellMetadata: {},
                transientDocumentMetadata: {},
                cellContentMetadata: {},
                transientOutputs: false
            }
        );
        disposables.add(notebook);

        {
            // transient
            let callCount = 0;
            const model = disposables.add(
                new NotebookFileWorkingCopyModel(
                    notebook,
                    mockNotebookService(
                        notebook,
                        new (class extends mock<INotebookSerializer>() {
                            override options: TransientOptions = {
                                transientOutputs: true,
                                transientDocumentMetadata: {},
                                transientCellMetadata: { bar: true },
                                cellContentMetadata: {}
                            };
                            override notebookToData(notebook: NotebookData) {
                                return asPromise(() => {
                                    callCount += 1;
                                    assert.strictEqual(notebook.cells[0].metadata!.foo, 123);
                                    assert.strictEqual(notebook.cells[0].metadata!.bar, undefined);
                                    return VSBuffer.fromString('');
                                });
                            }
                        })()
                    ),
                    configurationService,
                    telemetryService,
                    logservice
                )
            );

            await model.snapshot(SnapshotContext.Save, CancellationToken.None);
            assert.strictEqual(callCount, 1);
        }

        {
            // NOT transient
            let callCount = 0;
            const model = disposables.add(
                new NotebookFileWorkingCopyModel(
                    notebook,
                    mockNotebookService(
                        notebook,
                        new (class extends mock<INotebookSerializer>() {
                            override options: TransientOptions = {
                                transientOutputs: false,
                                transientCellMetadata: {},
                                transientDocumentMetadata: {},
                                cellContentMetadata: {}
                            };
                            override notebookToData(notebook: NotebookData) {
                                return asPromise(() => {
                                    callCount += 1;
                                    assert.strictEqual(notebook.cells[0].metadata!.foo, 123);
                                    assert.strictEqual(notebook.cells[0].metadata!.bar, 456);
                                    return VSBuffer.fromString('');
                                });
                            }
                        })()
                    ),
                    configurationService,
                    telemetryService,
                    logservice
                )
            );
            await model.snapshot(SnapshotContext.Save, CancellationToken.None);
            assert.strictEqual(callCount, 1);
        }
    });

    test('Notebooks with outputs beyond the size threshold will throw for backup snapshots', async function () {
        const outputLimit = 100;
        await configurationService.setUserConfiguration(
            NotebookSetting.outputBackupSizeLimit,
            (outputLimit * 1.0) / 1024
        );
        const largeOutput: IOutputDto = {
            outputId: '123',
            outputs: [{ mime: Mimes.text, data: VSBuffer.fromString('a'.repeat(outputLimit + 1)) }]
        };
        const notebook = instantiationService.createInstance(
            NotebookTextModel,
            'notebook',
            URI.file('test'),
            [
                {
                    cellKind: CellKind.Code,
                    language: 'foo',
                    mime: 'foo',
                    source: 'foo',
                    outputs: [largeOutput],
                    metadata: { foo: 123, bar: 456 }
                }
            ],
            {},
            {
                transientCellMetadata: {},
                transientDocumentMetadata: {},
                cellContentMetadata: {},
                transientOutputs: false
            }
        );
        disposables.add(notebook);

        let callCount = 0;
        const model = disposables.add(
            new NotebookFileWorkingCopyModel(
                notebook,
                mockNotebookService(
                    notebook,
                    new (class extends mock<INotebookSerializer>() {
                        override options: TransientOptions = {
                            transientOutputs: true,
                            transientDocumentMetadata: {},
                            transientCellMetadata: { bar: true },
                            cellContentMetadata: {}
                        };
                        override notebookToData(notebook: NotebookData) {
                            return asPromise(() => {
                                callCount += 1;
                                assert.strictEqual(notebook.cells[0].metadata!.foo, 123);
                                assert.strictEqual(notebook.cells[0].metadata!.bar, undefined);
                                return VSBuffer.fromString('');
                            });
                        }
                    })(),
                    configurationService
                ),
                configurationService,
                telemetryService,
                logservice
            )
        );

        try {
            await model.snapshot(SnapshotContext.Backup, CancellationToken.None);
            assert.fail('Expected snapshot to throw an error for large output');
        } catch (e) {
            assert.ok(e instanceof Error);
            assert.notEqual('code' in e ? e.code : undefined, 'ERR_ASSERTION', e.message);
        }

        await model.snapshot(SnapshotContext.Save, CancellationToken.None);
        assert.strictEqual(callCount, 1);
    });

    test('Notebook model will not return a save delegate if the serializer has not been retreived', async function () {
        const notebook = instantiationService.createInstance(
            NotebookTextModel,
            'notebook',
            URI.file('test'),
            [
                {
                    cellKind: CellKind.Code,
                    language: 'foo',
                    mime: 'foo',
                    source: 'foo',
                    outputs: [],
                    metadata: { foo: 123, bar: 456 }
                }
            ],
            {},
            {
                transientCellMetadata: {},
                transientDocumentMetadata: {},
                cellContentMetadata: {},
                transientOutputs: false
            }
        );
        disposables.add(notebook);

        const serializer = new (class extends mock<INotebookSerializer>() {
            override save(): Promise<IFileStatWithMetadata> {
                return Promise.resolve({ name: 'savedFile' } as IFileStatWithMetadata);
            }
        })();

        let resolveSerializer: (serializer: INotebookSerializer) => void = () => {};
        const serializerPromise = new Promise<INotebookSerializer>((resolve) => {
            resolveSerializer = resolve;
        });
        const notebookService = mockNotebookService(notebook, serializerPromise);
        void configurationService.setUserConfiguration(NotebookSetting.remoteSaving, true);

        const model = disposables.add(
            new NotebookFileWorkingCopyModel(
                notebook,
                notebookService,
                configurationService,
                telemetryService,
                logservice
            )
        );

        // the save method should not be set if the serializer is not yet resolved
        const notExist = model.save;
        assert.strictEqual(notExist, undefined);

        resolveSerializer(serializer);
        await model.getNotebookSerializer();
        const result = await model.save?.({}, {} as CancellationToken);

        assert.strictEqual(result!.name, 'savedFile');
    });
});

function mockNotebookService(
    notebook: NotebookTextModel,
    notebookSerializer: Promise<INotebookSerializer> | INotebookSerializer,
    configurationService: TestConfigurationService = new TestConfigurationService()
): INotebookService {
    return new (class extends mock<INotebookService>() {
        private serializer: INotebookSerializer | undefined = undefined;
        override async withNotebookDataProvider(_viewType: string): Promise<SimpleNotebookProviderInfo> {
            this.serializer = await notebookSerializer;
            return new SimpleNotebookProviderInfo(notebook.viewType, this.serializer, {
                id: new ExtensionIdentifier('test'),
                location: undefined
            });
        }
        override tryGetDataProviderSync(_viewType: string): SimpleNotebookProviderInfo | undefined {
            if (!this.serializer) {
                return undefined;
            }
            return new SimpleNotebookProviderInfo(notebook.viewType, this.serializer, {
                id: new ExtensionIdentifier('test'),
                location: undefined
            });
        }
        override async createNotebookTextDocumentSnapshot(
            uri: URI,
            context: SnapshotContext,
            _token: CancellationToken
        ): Promise<VSBufferReadableStream> {
            const info = await this.withNotebookDataProvider(notebook.viewType);
            const serializer = info.serializer;
            const outputSizeLimit =
                configurationService.getValue<number>(NotebookSetting.outputBackupSizeLimit) ?? 1024;
            const data: NotebookData = notebook.createSnapshot({
                context: context,
                outputSizeLimit: outputSizeLimit,
                transientOptions: serializer.options
            });
            const bytes = await serializer.notebookToData(data);

            return bufferToStream(bytes);
        }
    })();
}
