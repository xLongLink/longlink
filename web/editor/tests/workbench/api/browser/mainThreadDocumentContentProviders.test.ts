/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { TextEdit } from '@vswork/editor/common/languages.js';
import { IEditorWorkerService } from '@vswork/editor/common/services/editorWorker.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { createTextModel } from '@vswork/editor/tests/common/testTextModel.js';

import { MainThreadDocumentContentProviders } from '@/vs/workbench/api/browser/mainThreadDocumentContentProviders.js';
import { TestRPCProtocol } from '@web/editor/tests/workbench/api/common/testRPCProtocol.js';

suite('MainThreadDocumentContentProviders', function () {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('events are processed properly', function () {
        const uri = URI.parse('test:uri');
        const model = createTextModel('1', undefined, undefined, uri);

        const providers = new MainThreadDocumentContentProviders(
            new TestRPCProtocol(),
            null!,
            null!,
            new (class extends mock<IModelService>() {
                override getModel(_uri: URI) {
                    assert.strictEqual(uri.toString(), _uri.toString());
                    return model;
                }
            })(),
            new (class extends mock<IEditorWorkerService>() {
                override computeMoreMinimalEdits(_uri: URI, data: TextEdit[] | undefined) {
                    assert.strictEqual(model.getValue(), '1');
                    return Promise.resolve(data);
                }
            })()
        );

        store.add(model);
        store.add(providers);

        return new Promise<void>((resolve, reject) => {
            let expectedEvents = 1;
            store.add(
                model.onDidChangeContent((_e) => {
                    expectedEvents -= 1;
                    try {
                        assert.ok(expectedEvents >= 0);
                    } catch (err) {
                        reject(err instanceof Error ? err : new Error(String(err)));
                    }
                    if (model.getValue() === '1\n2\n3') {
                        model.dispose();
                        resolve();
                    }
                })
            );
            Promise.resolve(providers.$onVirtualDocumentChange(uri, '1\n2')).catch(onUnexpectedError);
            Promise.resolve(providers.$onVirtualDocumentChange(uri, '1\n2\n3')).catch(onUnexpectedError);
        });
    });

    test('model disposed during async operation', async function () {
        const uri = URI.parse('test:disposed');
        const model = createTextModel('initial', undefined, undefined, uri);

        let disposeModelDuringEdit = false;

        const providers = new MainThreadDocumentContentProviders(
            new TestRPCProtocol(),
            null!,
            null!,
            new (class extends mock<IModelService>() {
                override getModel(_uri: URI) {
                    assert.strictEqual(uri.toString(), _uri.toString());
                    return model;
                }
            })(),
            new (class extends mock<IEditorWorkerService>() {
                override async computeMoreMinimalEdits(_uri: URI, data: TextEdit[] | undefined) {
                    // Simulate async operation
                    await new Promise((resolve) => {
                        setTimeout(resolve, 10);
                    });

                    // Dispose model during the async operation if flag is set
                    if (disposeModelDuringEdit) {
                        model.dispose();
                    }

                    return data;
                }
            })()
        );

        store.add(model);
        store.add(providers);

        // First call should work normally
        await providers.$onVirtualDocumentChange(uri, 'updated');
        assert.strictEqual(model.getValue(), 'updated');

        // Second call should not throw even though model gets disposed during async operation
        disposeModelDuringEdit = true;
        await providers.$onVirtualDocumentChange(uri, 'should not apply');

        // Model should be disposed and value unchanged
        assert.ok(model.isDisposed());
    });
});
