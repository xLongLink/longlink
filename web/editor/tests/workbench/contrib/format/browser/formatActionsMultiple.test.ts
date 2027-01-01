/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise, DeferredPromise, timeout } from '@/vs/base/common/async.js';
import { CancellationToken } from '@/vs/base/common/cancellation.js';
import { URI } from '@/vs/base/common/uri.js';
import { mock } from '@web/editor/tests/core/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/editor/tests/core/common/utils.js';
import { Range } from '@/vs/editor/common/core/range.js';
import { Handler } from '@/vs/editor/common/editorCommon.js';
import { DocumentFormattingEditProvider, TextEdit } from '@/vs/editor/common/languages.js';
import { ITextModel } from '@/vs/editor/common/model.js';
import { IEditorWorkerService } from '@/vs/editor/common/services/editorWorker.js';
import { ILanguageFeaturesService } from '@/vs/editor/common/services/languageFeatures.js';
import { FormatOnType } from '@/vs/editor/contrib/format/browser/formatActions.js';
import {
    createTestCodeEditor,
    ITestCodeEditor,
    withAsyncTestCodeEditor
} from '@web/editor/tests/editor/browser/testCodeEditor.js';
import { TestEditorWorkerService } from '@web/editor/tests/editor/common/services/testEditorWorkerService.js';
import { createTextModel } from '@web/editor/tests/editor/common/testTextModel.js';
import { IAccessibilitySignalService } from '@/vs/platform/accessibilitySignal/browser/accessibilitySignalService.js';
import { CommandsRegistry } from '@/vs/platform/commands/common/commands.js';
import { IContextKeyService } from '@/vs/platform/contextkey/common/contextkey.js';
import { ExtensionIdentifier } from '@/vs/platform/extensions/common/extensions.js';
import { createDecorator } from '@/vs/platform/instantiation/common/instantiation.js';
import { ServiceCollection } from '@/vs/platform/instantiation/common/serviceCollection.js';
import { MockContextKeyService } from '@web/editor/tests/platform/keybinding/common/mockKeybindingService.js';
import '@/vs/workbench/contrib/format/browser/formatActionsMultiple.js';

const IEditorCancellationTokens = createDecorator<{ add(): () => void }>('IEditorCancelService');

suite('Format Actions Multiple', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('selects formatter argument case-insensitively', async () => {
        const invokedFormatters: string[] = [];
        const serviceCollection = new ServiceCollection(
            [
                IContextKeyService,
                new (class extends MockContextKeyService {
                    override contextMatchesRules(): boolean {
                        return true;
                    }
                })()
            ],
            [IAccessibilitySignalService, new (class extends mock<IAccessibilitySignalService>() {})()],
            [IEditorCancellationTokens, { add: () => () => {} }]
        );

        await withAsyncTestCodeEditor(
            'const value = 1;',
            { serviceCollection },
            async (editor, _viewModel, instantiationService) => {
                const languageFeaturesService = instantiationService.get(ILanguageFeaturesService);
                const createProvider = (extensionId: string): DocumentFormattingEditProvider => ({
                    extensionId: new ExtensionIdentifier(extensionId),
                    provideDocumentFormattingEdits: () => {
                        invokedFormatters.push(extensionId);
                        return [];
                    }
                });

                editor.registerDisposable(
                    languageFeaturesService.documentFormattingEditProvider.register(
                        '*',
                        createProvider('publisher.first')
                    )
                );
                editor.registerDisposable(
                    languageFeaturesService.documentFormattingEditProvider.register(
                        '*',
                        createProvider('publisher.requested')
                    )
                );

                const command = CommandsRegistry.getCommand('editor.action.formatDocument.multiple');
                assert.ok(command);

                await instantiationService.invokeFunction(command.handler, { formatter: 'PUBLISHER.REQUESTED' });
            }
        );

        assert.deepStrictEqual(invokedFormatters, ['publisher.requested']);
    });
});

suite('Format On Type', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    let editor: ITestCodeEditor;
    let originalModel: ITextModel;
    let nextModel: ITextModel;
    let response: DeferredPromise<TextEdit[]>;
    let token: CancellationToken;

    setup(() => {
        response = new DeferredPromise<TextEdit[]>();
        token = CancellationToken.None;
        const serviceCollection = new ServiceCollection(
            [
                IEditorWorkerService,
                new (class extends TestEditorWorkerService {
                    override computeMoreMinimalEdits(_resource: URI, edits: TextEdit[] | null | undefined) {
                        return asPromise(() => {
                            return edits ?? undefined;
                        });
                    }
                })()
            ],
            [
                IAccessibilitySignalService,
                new (class extends mock<IAccessibilitySignalService>() {
                    override async playSignal(): Promise<void> {}
                })()
            ]
        );
        originalModel = store.add(createTextModel('const x=1\nnext'));
        nextModel = store.add(createTextModel('const value=2;'));
        editor = store.add(createTestCodeEditor(originalModel, { formatOnType: true, serviceCollection }));
        editor.registerDisposable(
            editor.invokeWithinContext((accessor) =>
                accessor.get(ILanguageFeaturesService).onTypeFormattingEditProvider.register('*', {
                    autoFormatTriggerCharacters: [';'],
                    provideOnTypeFormattingEdits: (_model, _position, _ch, _options, requestToken) => {
                        token = requestToken;
                        return response.p;
                    }
                })
            )
        );
        editor.registerAndInstantiateContribution(FormatOnType.ID, FormatOnType);
        editor.setPosition({ lineNumber: 1, column: 10 });
        editor.trigger('keyboard', Handler.Type, { text: ';' });
    });

    async function completeFormatting() {
        const cancelled = token.isCancellationRequested;
        await response.complete([
            { range: new Range(1, 8, 1, 8), text: ' ' },
            { range: new Range(1, 9, 1, 9), text: ' ' }
        ]);
        await timeout(0);
        return { original: originalModel.getValue(), next: nextModel.getValue(), cancelled };
    }

    test('applies pending edits when the model is unchanged', async () => {
        assert.deepStrictEqual(await completeFormatting(), {
            original: 'const x = 1;\nnext',
            next: 'const value=2;',
            cancelled: false
        });
    });

    test('does not apply pending edits to a different model', async () => {
        editor.setModel(nextModel);
        assert.deepStrictEqual(await completeFormatting(), {
            original: 'const x=1;\nnext',
            next: 'const value=2;',
            cancelled: true
        });
    });

    test('does not apply pending edits after switching back to the original model', async () => {
        editor.setModel(nextModel);
        originalModel.applyEdits([{ range: new Range(1, 7, 1, 8), text: 'value' }]);
        editor.setModel(originalModel);
        assert.deepStrictEqual(await completeFormatting(), {
            original: 'const value=1;\nnext',
            next: 'const value=2;',
            cancelled: true
        });
    });

    test('cancels pending edits when the editor is disposed', async () => {
        editor.dispose();
        assert.deepStrictEqual(await completeFormatting(), {
            original: 'const x=1;\nnext',
            next: 'const value=2;',
            cancelled: true
        });
    });

    test('cancels pending edits when format on type is disabled', async () => {
        editor.updateOptions({ formatOnType: false });
        assert.deepStrictEqual(await completeFormatting(), {
            original: 'const x=1;\nnext',
            next: 'const value=2;',
            cancelled: true
        });
    });

    test('cancels pending edits after typing on the trigger line', async () => {
        editor.trigger('keyboard', Handler.Type, { text: ' ' });
        assert.deepStrictEqual(await completeFormatting(), {
            original: 'const x=1; \nnext',
            next: 'const value=2;',
            cancelled: true
        });
    });

    test('preserves pending edits after changes below the trigger line', async () => {
        editor.executeEdits('test', [{ range: new Range(2, 1, 2, 5), text: 'changed' }]);
        assert.deepStrictEqual(await completeFormatting(), {
            original: 'const x = 1;\nchanged',
            next: 'const value=2;',
            cancelled: false
        });
    });
});
