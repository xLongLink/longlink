/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { VSBuffer } from '@vswork/core/common/buffer.js';
import { CancellationToken, CancellationTokenSource } from '@vswork/core/common/cancellation.js';
import { basename, isEqual } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ResourceFileEdit } from '@vswork/editor/browser/services/bulkEditService.js';
import { WorkspaceFileEditOptions } from '@vswork/editor/common/languages.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { FileType, IFileContent, IFileService, IFileStatWithMetadata } from '@vswork/platform/files/common/files.js';
import { InstantiationService } from '@vswork/platform/instantiation/common/instantiationService.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { ILogService, NullLogService } from '@vswork/platform/log/common/log.js';
import { Progress } from '@vswork/platform/progress/common/progress.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { IUndoRedoElement, IUndoRedoService, UndoRedoGroup } from '@vswork/platform/undoRedo/common/undoRedo.js';

import { BulkFileEdits } from '../../../../../../src/vs/workbench/contrib/bulkEdit/browser/bulkFileEdits.js';
import { ITextFileService } from '../../../../../../src/vs/workbench/services/textfile/common/textfiles.js';
import {
    ICopyOperation,
    ICreateFileOperation,
    ICreateOperation,
    IDeleteOperation,
    IWorkingCopyFileService,
    WorkingCopyFileOperationCancellationError
} from '../../../../../../src/vs/workbench/services/workingCopy/common/workingCopyFileService.js';
import { mock } from '../../../common/workbenchTestServices.js';

suite('BulkFileEdits', function () {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    function fileContent(resource: URI, type: FileType, value: VSBuffer): IFileContent & IFileStatWithMetadata {
        return {
            resource,
            name: basename(resource),
            isFile: (type & FileType.File) !== 0,
            isDirectory: (type & FileType.Directory) !== 0,
            isSymbolicLink: (type & FileType.SymbolicLink) !== 0,
            mtime: 0,
            ctime: 0,
            etag: '',
            size: 3,
            readonly: false,
            locked: false,
            executable: false,
            children: undefined,
            value
        };
    }

    async function applyAndUndo(
        edits: ResourceFileEdit[],
        fileService: IFileService,
        workingCopyFileService: IWorkingCopyFileService,
        token = CancellationToken.None
    ): Promise<void> {
        let undoElement: IUndoRedoElement | undefined;
        const undoRedoService = new (class extends mock<IUndoRedoService>() {
            override pushElement(element: IUndoRedoElement): void {
                undoElement = element;
            }
        })();
        const textFileService = new (class extends mock<ITextFileService>() {
            override getEncodedReadable(): Promise<never> {
                return asPromise(() => {
                    assert.fail('Undo must restore the original contents, not create an empty file');
                });
            }
        })();

        const instantiationService = store.add(
            new InstantiationService(
                new ServiceCollection(
                    [IConfigurationService, new TestConfigurationService()],
                    [IFileService, fileService],
                    [ILogService, new NullLogService()],
                    [ITextFileService, textFileService],
                    [IUndoRedoService, undoRedoService],
                    [IWorkingCopyFileService, workingCopyFileService]
                ),
                true
            )
        );
        const bulkFileEdits = instantiationService.createInstance(
            BulkFileEdits,
            'Edit',
            'edit',
            new UndoRedoGroup(),
            undefined,
            false,
            Progress.None,
            token,
            edits
        );

        await bulkFileEdits.apply();
        assert.ok(undoElement);
        await undoElement.undo();
    }

    async function applyDelete(types: readonly FileType[], options?: WorkspaceFileEditOptions) {
        const files = types.map((type, index) =>
            fileContent(URI.file(`/workspace/entry-${index}`), type, VSBuffer.fromByteArray([index, 128, 255]))
        );

        function getFile(resource: URI) {
            const file = files.find((file) => isEqual(file.resource, resource));
            assert.ok(file);
            return file;
        }

        const operations: {
            kind: 'read' | 'delete' | 'create' | 'createFolder';
            resource: string;
            contents?: number[];
        }[] = [];
        const fileService = new (class extends mock<IFileService>() {
            override resolve(resource: URI): Promise<IFileStatWithMetadata> {
                return asPromise(() => {
                    return getFile(resource);
                });
            }

            override hasCapability(): boolean {
                return false;
            }

            override readFile(resource: URI): Promise<IFileContent> {
                return asPromise(() => {
                    operations.push({ kind: 'read', resource: resource.path });
                    return getFile(resource);
                });
            }
        })();

        const workingCopyFileService = new (class extends mock<IWorkingCopyFileService>() {
            override delete(deletes: IDeleteOperation[]): Promise<void> {
                return asPromise(() => {
                    for (const { resource } of deletes) {
                        operations.push({ kind: 'delete', resource: resource.path });
                    }
                });
            }

            override create(creates: ICreateFileOperation[]): Promise<readonly IFileStatWithMetadata[]> {
                return asPromise(() => {
                    for (const { resource, contents } of creates) {
                        assert.ok(contents instanceof VSBuffer);
                        operations.push({
                            kind: 'create',
                            resource: resource.path,
                            contents: Array.from(contents.buffer)
                        });
                    }
                    return [];
                });
            }

            override createFolder(creates: ICreateOperation[]): Promise<readonly IFileStatWithMetadata[]> {
                return asPromise(() => {
                    for (const { resource } of creates) {
                        operations.push({ kind: 'createFolder', resource: resource.path });
                    }
                    return [];
                });
            }
        })();

        const edits = files.map(
            (file) =>
                new ResourceFileEdit(file.resource, undefined, {
                    recursive: true,
                    folder: file.isDirectory,
                    ...options
                })
        );
        await applyAndUndo(edits, fileService, workingCopyFileService);

        return operations;
    }

    test('delete skips undo contents for non-regular files', async () => {
        assert.deepStrictEqual(await applyDelete([FileType.Unknown]), [
            { kind: 'delete', resource: '/workspace/entry-0' }
        ]);
    });

    test('delete preserves undo contents for regular files', async () => {
        assert.deepStrictEqual(await applyDelete([FileType.File]), [
            { kind: 'read', resource: '/workspace/entry-0' },
            { kind: 'delete', resource: '/workspace/entry-0' },
            { kind: 'create', resource: '/workspace/entry-0', contents: [0, 128, 255] }
        ]);
    });

    test('undo restores only regular files in a mixed deletion', async () => {
        assert.deepStrictEqual(await applyDelete([FileType.File, FileType.Unknown, FileType.File]), [
            { kind: 'read', resource: '/workspace/entry-0' },
            { kind: 'read', resource: '/workspace/entry-2' },
            { kind: 'delete', resource: '/workspace/entry-0' },
            { kind: 'delete', resource: '/workspace/entry-1' },
            { kind: 'delete', resource: '/workspace/entry-2' },
            { kind: 'create', resource: '/workspace/entry-0', contents: [0, 128, 255] },
            { kind: 'create', resource: '/workspace/entry-2', contents: [2, 128, 255] }
        ]);
    });

    test('delete does not restore non-regular files when the folder option is set', async () => {
        assert.deepStrictEqual(await applyDelete([FileType.Unknown], { folder: true }), [
            { kind: 'delete', resource: '/workspace/entry-0' }
        ]);
    });

    test('delete preserves undo for empty folders', async () => {
        assert.deepStrictEqual(await applyDelete([FileType.Directory]), [
            { kind: 'delete', resource: '/workspace/entry-0' },
            { kind: 'createFolder', resource: '/workspace/entry-0' }
        ]);
    });

    test('delete skips undo contents exceeding the size limit', async () => {
        assert.deepStrictEqual(await applyDelete([FileType.File], { maxSize: 2 }), [
            { kind: 'delete', resource: '/workspace/entry-0' }
        ]);
    });

    test('cancelled copy only undoes the copies that completed', async () => {
        const cts = store.add(new CancellationTokenSource());
        const operations: string[] = [];
        const fileService = new (class extends mock<IFileService>() {
            override resolve(resource: URI): Promise<IFileStatWithMetadata> {
                return asPromise(() => {
                    return fileContent(resource, FileType.File, VSBuffer.fromString('abc'));
                });
            }

            override hasCapability(): boolean {
                return false;
            }

            override readFile(resource: URI): Promise<IFileContent> {
                return asPromise(() => {
                    return fileContent(resource, FileType.File, VSBuffer.fromString('abc'));
                });
            }
        })();

        const workingCopyFileService = new (class extends mock<IWorkingCopyFileService>() {
            override copy(copies: ICopyOperation[]): Promise<readonly IFileStatWithMetadata[]> {
                return asPromise(() => {
                    const [completed] = copies;
                    operations.push(`copy ${completed.file.target.path}`);
                    cts.cancel();
                    throw new WorkingCopyFileOperationCancellationError([
                        fileContent(completed.file.target, FileType.File, VSBuffer.fromString('abc'))
                    ]);
                });
            }

            override delete(deletes: IDeleteOperation[]): Promise<void> {
                return asPromise(() => {
                    operations.push(...deletes.map(({ resource }) => `delete ${resource.path}`));
                });
            }
        })();

        const edits = [0, 1].map(
            (index) =>
                new ResourceFileEdit(URI.file(`/workspace/source-${index}`), URI.file(`/workspace/target-${index}`), {
                    copy: true
                })
        );
        await applyAndUndo(edits, fileService, workingCopyFileService, cts.token);

        assert.deepStrictEqual(operations, ['copy /workspace/target-0', 'delete /workspace/target-0']);
    });
});
