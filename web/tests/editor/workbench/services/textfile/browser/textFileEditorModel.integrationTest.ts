/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { bufferToStream, VSBuffer } from '@/vs/base/common/buffer.js';
import { CancellationToken } from '@/vs/base/common/cancellation.js';
import { DisposableStore, toDisposable } from '@/vs/base/common/lifecycle.js';
import { URI } from '@/vs/base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite, toResource } from '@web/tests/editor/core/common/utils.js';
import { createTextBufferFactoryFromStream } from '@/vs/editor/common/model/textModel.js';
import { IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';

import { TextFileEditorModel } from '@/vs/workbench/services/textfile/common/textFileEditorModel.js';
import { TextFileEditorModelManager } from '@/vs/workbench/services/textfile/common/textFileEditorModelManager.js';
import { TestServiceAccessor, workbenchInstantiationService } from '@web/tests/editor/workbench/browser/workbenchTestServices.js';

suite('Files - TextFileEditorModel (integration)', () => {
    const disposables = new DisposableStore();

    let instantiationService: IInstantiationService;
    let accessor: TestServiceAccessor;
    let content: string;

    setup(() => {
        instantiationService = workbenchInstantiationService(undefined, disposables);
        accessor = instantiationService.createInstance(TestServiceAccessor);
        content = accessor.fileService.getContent();
        disposables.add(toDisposable(() => accessor.fileService.setContent(content)));
        disposables.add(<TextFileEditorModelManager>accessor.textFileService.files);
    });

    teardown(() => {
        disposables.clear();
    });

    test('backup and restore (simple)', async function () {
        return testBackupAndRestore(
            toResource.call(this, '/path/index_async.txt'),
            toResource.call(this, '/path/index_async2.txt'),
            'Some very small file text content.'
        );
    });

    test('backup and restore (large, #121347)', async function () {
        const largeContent = '국어한\n'.repeat(100000);
        return testBackupAndRestore(
            toResource.call(this, '/path/index_async.txt'),
            toResource.call(this, '/path/index_async2.txt'),
            largeContent
        );
    });

    async function testBackupAndRestore(resourceA: URI, resourceB: URI, contents: string): Promise<void> {
        const originalModel: TextFileEditorModel = disposables.add(
            instantiationService.createInstance(TextFileEditorModel, resourceA, 'utf8', undefined)
        );
        await originalModel.resolve({
            contents: await createTextBufferFactoryFromStream(
                await accessor.textFileService.getDecodedStream(
                    resourceA,
                    bufferToStream(VSBuffer.fromString(contents))
                )
            )
        });

        assert.strictEqual(originalModel.textEditorModel?.getValue(), contents);

        const backup = await originalModel.backup(CancellationToken.None);
        const modelRestoredIdentifier = { typeId: originalModel.typeId, resource: resourceB };
        await accessor.workingCopyBackupService.backup(modelRestoredIdentifier, backup.content);

        const modelRestored: TextFileEditorModel = disposables.add(
            instantiationService.createInstance(
                TextFileEditorModel,
                modelRestoredIdentifier.resource,
                'utf8',
                undefined
            )
        );
        await modelRestored.resolve();

        assert.strictEqual(modelRestored.textEditorModel?.getValue(), contents);
        assert.strictEqual(modelRestored.isDirty(), true);
    }

    ensureNoDisposablesAreLeakedInTestSuite();
});
