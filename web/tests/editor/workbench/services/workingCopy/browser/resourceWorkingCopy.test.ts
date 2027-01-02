/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { CancellationToken } from '@/base/common/cancellation.js';
import { Event } from '@/base/common/event.js';
import { DisposableStore } from '@/base/common/lifecycle.js';
import { URI } from '@/base/common/uri.js';
import { runWithFakedTimers } from '@web/tests/editor/core/common/timeTravelScheduler.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/tests/editor/core/common/utils.js';
import { FileChangesEvent, FileChangeType } from '@/platform/files/common/files.js';
import { IInstantiationService } from '@/platform/instantiation/common/instantiation.js';

import { IRevertOptions, ISaveOptions } from '@/workbench/common/editor.js';
import { ResourceWorkingCopy } from '@/workbench/services/workingCopy/common/resourceWorkingCopy.js';
import {
    IWorkingCopyBackup,
    WorkingCopyCapabilities
} from '@/workbench/services/workingCopy/common/workingCopy.js';
import { TestServiceAccessor, workbenchInstantiationService } from '@web/tests/editor/workbench/browser/workbenchTestServices.js';

suite('ResourceWorkingCopy', function () {
    class TestResourceWorkingCopy extends ResourceWorkingCopy {
        name = 'testName';
        typeId = 'testTypeId';
        capabilities = WorkingCopyCapabilities.None;
        onDidChangeDirty = Event.None;
        onDidChangeContent = Event.None;
        onDidSave = Event.None;
        isDirty(): boolean {
            return false;
        }
        backup(_token: CancellationToken): Promise<IWorkingCopyBackup> {
            return Promise.reject(new Error('Method not implemented.'));
        }
        save(_options?: ISaveOptions): Promise<boolean> {
            return Promise.resolve(false);
        }
        async revert(_options?: IRevertOptions): Promise<void> {}
    }

    const disposables = new DisposableStore();
    const resource = URI.file('test/resource');
    let instantiationService: IInstantiationService;
    let accessor: TestServiceAccessor;
    let workingCopy: TestResourceWorkingCopy;

    function createWorkingCopy(uri: URI = resource) {
        return new TestResourceWorkingCopy(uri, accessor.fileService);
    }

    setup(() => {
        instantiationService = workbenchInstantiationService(undefined, disposables);
        accessor = instantiationService.createInstance(TestServiceAccessor);

        workingCopy = disposables.add(createWorkingCopy());
    });

    teardown(() => {
        disposables.clear();
    });

    test('orphaned tracking', async () => {
        return runWithFakedTimers({}, async () => {
            assert.strictEqual(workingCopy.isOrphaned(), false);

            let onDidChangeOrphanedPromise = Event.toPromise(workingCopy.onDidChangeOrphaned);
            accessor.fileService.notExistsSet.set(resource, true);
            accessor.fileService.fireFileChanges(
                new FileChangesEvent([{ resource, type: FileChangeType.DELETED }], false)
            );

            await onDidChangeOrphanedPromise;
            assert.strictEqual(workingCopy.isOrphaned(), true);

            onDidChangeOrphanedPromise = Event.toPromise(workingCopy.onDidChangeOrphaned);
            accessor.fileService.notExistsSet.delete(resource);
            accessor.fileService.fireFileChanges(
                new FileChangesEvent([{ resource, type: FileChangeType.ADDED }], false)
            );

            await onDidChangeOrphanedPromise;
            assert.strictEqual(workingCopy.isOrphaned(), false);
        });
    });

    test('dispose, isDisposed', () => {
        assert.strictEqual(workingCopy.isDisposed(), false);

        let disposedEvent = false;
        disposables.add(
            workingCopy.onWillDispose(() => {
                disposedEvent = true;
            })
        );

        workingCopy.dispose();

        assert.strictEqual(workingCopy.isDisposed(), true);
        assert.strictEqual(disposedEvent, true);
    });

    ensureNoDisposablesAreLeakedInTestSuite();
});
