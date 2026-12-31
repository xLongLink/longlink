/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { timeout } from '@vswork/core/common/async.js';
import { bufferToReadable, VSBuffer } from '@vswork/core/common/buffer.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { isWindows } from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite, toResource } from '@vswork/core/tests/common/utils.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILogService } from '@vswork/platform/log/common/log.js';

import { EditorPart } from '../../../../../../src/vs/workbench/browser/parts/editor/editorPart.js';
import { IUntitledTextResourceEditorInput } from '../../../../../../src/vs/workbench/common/editor.js';
import { EditorService } from '../../../../../../src/vs/workbench/services/editor/browser/editorService.js';
import { IEditorGroupsService } from '../../../../../../src/vs/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../../../../src/vs/workbench/services/editor/common/editorService.js';
import { IFilesConfigurationService } from '../../../../../../src/vs/workbench/services/filesConfiguration/common/filesConfigurationService.js';
import { ILifecycleService, LifecyclePhase } from '../../../../../../src/vs/workbench/services/lifecycle/common/lifecycle.js';
import { UntitledTextEditorInput } from '../../../../../../src/vs/workbench/services/untitled/common/untitledTextEditorInput.js';
import { BrowserWorkingCopyBackupTracker } from '../../../../../../src/vs/workbench/services/workingCopy/browser/workingCopyBackupTracker.js';
import { IWorkingCopyBackup } from '../../../../../../src/vs/workbench/services/workingCopy/common/workingCopy.js';
import { IWorkingCopyBackupService } from '../../../../../../src/vs/workbench/services/workingCopy/common/workingCopyBackup.js';
import {
    IWorkingCopyEditorHandler,
    IWorkingCopyEditorService
} from '../../../../../../src/vs/workbench/services/workingCopy/common/workingCopyEditorService.js';
import { IWorkingCopyService } from '../../../../../../src/vs/workbench/services/workingCopy/common/workingCopyService.js';
import {
    createEditorPart,
    InMemoryTestWorkingCopyBackupService,
    registerTestResourceEditor,
    TestServiceAccessor,
    toTypedWorkingCopyId,
    toUntypedWorkingCopyId,
    workbenchInstantiationService,
    workbenchTeardown
} from '../../../browser/workbenchTestServices.js';
import { TestWorkingCopy } from '../../../common/workbenchTestServices.js';

suite('WorkingCopyBackupTracker (browser)', function () {
    let accessor: TestServiceAccessor;
    const disposables = new DisposableStore();

    setup(() => {
        disposables.add(registerTestResourceEditor());
    });

    teardown(async () => {
        await workbenchTeardown(accessor.instantiationService);

        disposables.clear();
    });

    class TestWorkingCopyBackupTracker extends BrowserWorkingCopyBackupTracker {
        constructor(
            @IWorkingCopyBackupService
            workingCopyBackupService: IWorkingCopyBackupService,
            @IFilesConfigurationService
            filesConfigurationService: IFilesConfigurationService,
            @IWorkingCopyService workingCopyService: IWorkingCopyService,
            @ILifecycleService lifecycleService: ILifecycleService,
            @ILogService logService: ILogService,
            @IWorkingCopyEditorService
            workingCopyEditorService: IWorkingCopyEditorService,
            @IEditorService editorService: IEditorService
        ) {
            super(
                workingCopyBackupService,
                filesConfigurationService,
                workingCopyService,
                lifecycleService,
                logService,
                workingCopyEditorService,
                editorService
            );
        }

        protected override getBackupScheduleDelay(): number {
            return 10; // Reduce timeout for tests
        }

        get pendingBackupOperationCount(): number {
            return this.pendingBackupOperations.size;
        }

        getUnrestoredBackups() {
            return this.unrestoredBackups;
        }

        async testRestoreBackups(handler: IWorkingCopyEditorHandler): Promise<void> {
            return super.restoreBackups(handler);
        }
    }

    class TestUntitledTextEditorInput extends UntitledTextEditorInput {
        resolved = false;

        override resolve() {
            this.resolved = true;

            return super.resolve();
        }
    }

    async function createTracker(): Promise<{
        accessor: TestServiceAccessor;
        part: EditorPart;
        tracker: TestWorkingCopyBackupTracker;
        workingCopyBackupService: InMemoryTestWorkingCopyBackupService;
        instantiationService: IInstantiationService;
    }> {
        const workingCopyBackupService = disposables.add(new InMemoryTestWorkingCopyBackupService());
        const instantiationService = workbenchInstantiationService(undefined, disposables);
        instantiationService.stub(IWorkingCopyBackupService, workingCopyBackupService);

        const part = await createEditorPart(instantiationService, disposables);
        instantiationService.stub(IEditorGroupsService, part);

        disposables.add(registerTestResourceEditor());

        const editorService: EditorService = disposables.add(
            instantiationService.createInstance(EditorService, undefined)
        );
        instantiationService.stub(IEditorService, editorService);

        accessor = instantiationService.createInstance(TestServiceAccessor);

        const tracker = disposables.add(instantiationService.createInstance(TestWorkingCopyBackupTracker));

        return { accessor, part, tracker, workingCopyBackupService: workingCopyBackupService, instantiationService };
    }

    async function untitledBackupTest(
        untitled: IUntitledTextResourceEditorInput = { resource: undefined }
    ): Promise<void> {
        const { accessor, workingCopyBackupService } = await createTracker();

        const untitledTextEditor = disposables.add(
            (await accessor.editorService.openEditor(untitled))?.input as UntitledTextEditorInput
        );
        const untitledTextModel = disposables.add(await untitledTextEditor.resolve());

        if (!untitled?.contents) {
            untitledTextModel.textEditorModel?.setValue('Super Good');
        }

        await workingCopyBackupService.joinBackupResource();

        assert.strictEqual(workingCopyBackupService.hasBackupSync(untitledTextModel), true);

        untitledTextModel.dispose();

        await workingCopyBackupService.joinDiscardBackup();

        assert.strictEqual(workingCopyBackupService.hasBackupSync(untitledTextModel), false);
    }

    test('Track backups (untitled)', function () {
        return untitledBackupTest();
    });

    test('Track backups (untitled with initial contents)', function () {
        return untitledBackupTest({ resource: undefined, contents: 'Foo Bar' });
    });

    test('Track backups (custom)', async function () {
        const { accessor, tracker, workingCopyBackupService } = await createTracker();

        class TestBackupWorkingCopy extends TestWorkingCopy {
            constructor(resource: URI) {
                super(resource);

                disposables.add(accessor.workingCopyService.registerWorkingCopy(this));
            }

            readonly backupDelay = 10;

            override async backup(_token: CancellationToken): Promise<IWorkingCopyBackup> {
                await timeout(0);

                return {};
            }
        }

        const resource: URI = toResource.call(this, '/path/custom.txt');
        const customWorkingCopy = disposables.add(new TestBackupWorkingCopy(resource));

        // Normal
        customWorkingCopy.setDirty(true);
        assert.strictEqual(tracker.pendingBackupOperationCount, 1);
        await workingCopyBackupService.joinBackupResource();
        assert.strictEqual(workingCopyBackupService.hasBackupSync(customWorkingCopy), true);

        customWorkingCopy.setDirty(false);
        customWorkingCopy.setDirty(true);
        assert.strictEqual(tracker.pendingBackupOperationCount, 1);
        await workingCopyBackupService.joinBackupResource();
        assert.strictEqual(workingCopyBackupService.hasBackupSync(customWorkingCopy), true);

        customWorkingCopy.setDirty(false);
        assert.strictEqual(tracker.pendingBackupOperationCount, 1);
        await workingCopyBackupService.joinDiscardBackup();
        assert.strictEqual(workingCopyBackupService.hasBackupSync(customWorkingCopy), false);

        // Cancellation
        customWorkingCopy.setDirty(true);
        await timeout(0);
        customWorkingCopy.setDirty(false);
        assert.strictEqual(tracker.pendingBackupOperationCount, 1);
        await workingCopyBackupService.joinDiscardBackup();
        assert.strictEqual(workingCopyBackupService.hasBackupSync(customWorkingCopy), false);
    });

    async function restoreBackupsInit(): Promise<[TestWorkingCopyBackupTracker, TestServiceAccessor]> {
        const fooFile = URI.file(isWindows ? 'c:\\Foo' : '/Foo');
        const barFile = URI.file(isWindows ? 'c:\\Bar' : '/Bar');
        const untitledFile1 = URI.from({ scheme: Schemas.untitled, path: 'Untitled-1' });
        const untitledFile2 = URI.from({ scheme: Schemas.untitled, path: 'Untitled-2' });

        const workingCopyBackupService = disposables.add(new InMemoryTestWorkingCopyBackupService());
        const instantiationService = workbenchInstantiationService(undefined, disposables);
        instantiationService.stub(IWorkingCopyBackupService, workingCopyBackupService);

        const part = await createEditorPart(instantiationService, disposables);
        instantiationService.stub(IEditorGroupsService, part);

        const editorService: EditorService = disposables.add(
            instantiationService.createInstance(EditorService, undefined)
        );
        instantiationService.stub(IEditorService, editorService);

        accessor = instantiationService.createInstance(TestServiceAccessor);

        // Backup 2 normal files and 2 untitled files
        const untitledFile1WorkingCopyId = toUntypedWorkingCopyId(untitledFile1);
        const untitledFile2WorkingCopyId = toTypedWorkingCopyId(untitledFile2);
        await workingCopyBackupService.backup(
            untitledFile1WorkingCopyId,
            bufferToReadable(VSBuffer.fromString('untitled-1'))
        );
        await workingCopyBackupService.backup(
            untitledFile2WorkingCopyId,
            bufferToReadable(VSBuffer.fromString('untitled-2'))
        );

        const fooFileWorkingCopyId = toUntypedWorkingCopyId(fooFile);
        const barFileWorkingCopyId = toTypedWorkingCopyId(barFile);
        await workingCopyBackupService.backup(fooFileWorkingCopyId, bufferToReadable(VSBuffer.fromString('fooFile')));
        await workingCopyBackupService.backup(barFileWorkingCopyId, bufferToReadable(VSBuffer.fromString('barFile')));

        const tracker = disposables.add(instantiationService.createInstance(TestWorkingCopyBackupTracker));

        accessor.lifecycleService.phase = LifecyclePhase.Restored;

        return [tracker, accessor];
    }

    test('Restore backups (basics, some handled)', async function () {
        const [tracker, accessor] = await restoreBackupsInit();

        assert.strictEqual(tracker.getUnrestoredBackups().size, 0);

        let handlesCounter = 0;
        let isOpenCounter = 0;
        let createEditorCounter = 0;

        await tracker.testRestoreBackups({
            handles: (workingCopy) => {
                handlesCounter++;

                return workingCopy.typeId === 'testBackupTypeId';
            },
            isOpen: (_workingCopy, _editor) => {
                isOpenCounter++;

                return false;
            },
            createEditor: (_workingCopy) => {
                createEditorCounter++;

                return disposables.add(
                    accessor.instantiationService.createInstance(
                        TestUntitledTextEditorInput,
                        accessor.untitledTextEditorService.create({ initialValue: 'foo' })
                    )
                );
            }
        });

        assert.strictEqual(handlesCounter, 4);
        assert.strictEqual(isOpenCounter, 0);
        assert.strictEqual(createEditorCounter, 2);

        assert.strictEqual(accessor.editorService.count, 2);
        assert.ok(accessor.editorService.editors.every((editor) => editor.isDirty()));
        assert.strictEqual(tracker.getUnrestoredBackups().size, 2);

        for (const editor of accessor.editorService.editors) {
            assert.ok(editor instanceof TestUntitledTextEditorInput);
            assert.strictEqual(editor.resolved, true);
        }
    });

    test('Restore backups (basics, none handled)', async function () {
        const [tracker, accessor] = await restoreBackupsInit();

        await tracker.testRestoreBackups({
            handles: (_workingCopy) => false,
            isOpen: (_workingCopy, _editor) => {
                throw new Error('unexpected');
            },
            createEditor: (_workingCopy) => {
                throw new Error('unexpected');
            }
        });

        assert.strictEqual(accessor.editorService.count, 0);
        assert.strictEqual(tracker.getUnrestoredBackups().size, 4);
    });

    test('Restore backups (basics, error case)', async function () {
        const [tracker] = await restoreBackupsInit();

        try {
            await tracker.testRestoreBackups({
                handles: (_workingCopy) => true,
                isOpen: (_workingCopy, _editor) => {
                    throw new Error('unexpected');
                },
                createEditor: (_workingCopy) => {
                    throw new Error('unexpected');
                }
            });
        } catch {
            // ignore
        }

        assert.strictEqual(tracker.getUnrestoredBackups().size, 4);
    });

    test('Restore backups (multiple handlers)', async function () {
        const [tracker, accessor] = await restoreBackupsInit();

        const firstHandler = tracker.testRestoreBackups({
            handles: (workingCopy) => {
                return workingCopy.typeId === 'testBackupTypeId';
            },
            isOpen: (_workingCopy, _editor) => {
                return false;
            },
            createEditor: (_workingCopy) => {
                return disposables.add(
                    accessor.instantiationService.createInstance(
                        TestUntitledTextEditorInput,
                        accessor.untitledTextEditorService.create({ initialValue: 'foo' })
                    )
                );
            }
        });

        const secondHandler = tracker.testRestoreBackups({
            handles: (workingCopy) => {
                return workingCopy.typeId.length === 0;
            },
            isOpen: (_workingCopy, _editor) => {
                return false;
            },
            createEditor: (_workingCopy) => {
                return disposables.add(
                    accessor.instantiationService.createInstance(
                        TestUntitledTextEditorInput,
                        accessor.untitledTextEditorService.create({ initialValue: 'foo' })
                    )
                );
            }
        });

        await Promise.all([firstHandler, secondHandler]);

        assert.strictEqual(accessor.editorService.count, 4);
        assert.ok(accessor.editorService.editors.every((editor) => editor.isDirty()));
        assert.strictEqual(tracker.getUnrestoredBackups().size, 0);

        for (const editor of accessor.editorService.editors) {
            assert.ok(editor instanceof TestUntitledTextEditorInput);
            assert.strictEqual(editor.resolved, true);
        }
    });

    test('Restore backups (editors already opened)', async function () {
        const [tracker, accessor] = await restoreBackupsInit();

        assert.strictEqual(tracker.getUnrestoredBackups().size, 0);

        let handlesCounter = 0;
        let isOpenCounter = 0;

        const editor1 = disposables.add(
            accessor.instantiationService.createInstance(
                TestUntitledTextEditorInput,
                accessor.untitledTextEditorService.create({ initialValue: 'foo' })
            )
        );
        const editor2 = disposables.add(
            accessor.instantiationService.createInstance(
                TestUntitledTextEditorInput,
                accessor.untitledTextEditorService.create({ initialValue: 'foo' })
            )
        );

        await accessor.editorService.openEditors([{ editor: editor1 }, { editor: editor2 }]);

        editor1.resolved = false;
        editor2.resolved = false;

        await tracker.testRestoreBackups({
            handles: (workingCopy) => {
                handlesCounter++;

                return workingCopy.typeId === 'testBackupTypeId';
            },
            isOpen: (_workingCopy, _editor) => {
                isOpenCounter++;

                return true;
            },
            createEditor: (_workingCopy) => {
                throw new Error('unexpected');
            }
        });

        assert.strictEqual(handlesCounter, 4);
        assert.strictEqual(isOpenCounter, 4);

        assert.strictEqual(accessor.editorService.count, 2);
        assert.strictEqual(tracker.getUnrestoredBackups().size, 2);

        for (const editor of accessor.editorService.editors) {
            assert.ok(editor instanceof TestUntitledTextEditorInput);

            // assert that we only call `resolve` on inactive editors
            if (accessor.editorService.isVisible(editor)) {
                assert.strictEqual(editor.resolved, false);
            } else {
                assert.strictEqual(editor.resolved, true);
            }
        }
    });

    ensureNoDisposablesAreLeakedInTestSuite();
});
