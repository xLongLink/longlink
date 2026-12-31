/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { ModifierKeyEmitter } from '@vswork/core/browser/dom.js';
import { asPromise, timeout } from '@vswork/core/common/async.js';
import { setUnexpectedErrorHandler } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { autorun } from '@vswork/core/common/observable.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { runWithFakedTimers } from '@vswork/core/tests/common/timeTravelScheduler.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IAccessibilitySignalService } from '@vswork/platform/accessibilitySignal/browser/accessibilitySignalService.js';
import { IMenu, IMenuService } from '@vswork/platform/actions/common/actions.js';
import { IDefaultAccountService } from '@vswork/platform/defaultAccount/common/defaultAccount.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { ILabelService } from '@vswork/platform/label/common/label.js';
import { ILogService, NullLogService } from '@vswork/platform/log/common/log.js';
import { InMemoryStorageService, IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { NullTelemetryService } from '@vswork/platform/telemetry/common/telemetryUtils.js';
import { MockKeybindingService } from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { Range } from '../../../../../../src/vs/editor/common/core/range.js';
import {
    CompletionItemKind,
    CompletionItemProvider,
    InlineCompletionsProvider
} from '../../../../../../src/vs/editor/common/languages.js';
import { IEditorWorkerService } from '../../../../../../src/vs/editor/common/services/editorWorker.js';
import { ILanguageFeaturesService } from '../../../../../../src/vs/editor/common/services/languageFeatures.js';
import { LanguageFeaturesService } from '../../../../../../src/vs/editor/common/services/languageFeaturesService.js';
import { ViewModel } from '../../../../../../src/vs/editor/common/viewModel/viewModelImpl.js';
import { InlineCompletionsController } from '../../../../../../src/vs/editor/contrib/inlineCompletions/browser/controller/inlineCompletionsController.js';
import { InlineCompletionsModel } from '../../../../../../src/vs/editor/contrib/inlineCompletions/browser/model/inlineCompletionsModel.js';
import { InlineSuggestionsView } from '../../../../../../src/vs/editor/contrib/inlineCompletions/browser/view/inlineSuggestionsView.js';
import { SuggestController } from '../../../../../../src/vs/editor/contrib/suggest/browser/suggestController.js';
import { ISuggestMemoryService } from '../../../../../../src/vs/editor/contrib/suggest/browser/suggestMemory.js';
import {
    ITestCodeEditor,
    TestCodeEditorInstantiationOptions,
    withAsyncTestCodeEditor
} from '../../../browser/testCodeEditor.js';
import { GhostTextContext } from './utils.js';

suite('Suggest Widget Model', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    setup(() => {
        setUnexpectedErrorHandler(function (err) {
            throw err;
        });
    });

    // This test is skipped because the fix for this causes https://github.com/microsoft/vscode/issues/166023
    test.skip('Active', async () => {
        await withAsyncTestCodeEditorAndInlineCompletionsModel(
            '',
            { fakeClock: true, provider },
            async ({ editor, context, model }) => {
                let last: boolean | undefined = undefined;
                const history = new Array<boolean>();
                const d = autorun((reader) => {
                    /** @description debug */
                    const selectedSuggestItem = !!model.debugGetSelectedSuggestItem().read(reader);
                    if (last !== selectedSuggestItem) {
                        last = selectedSuggestItem;
                        history.push(last);
                    }
                });

                context.keyboardType('h');
                const suggestController = editor.getContribution(SuggestController.ID) as SuggestController;
                suggestController.triggerSuggest();
                await timeout(1000);
                assert.deepStrictEqual(history.splice(0), [false, true]);

                context.keyboardType('.');
                await timeout(1000);

                // No flicker here
                assert.deepStrictEqual(history.splice(0), []);
                suggestController.cancelSuggestWidget();
                await timeout(1000);

                assert.deepStrictEqual(history.splice(0), [false]);

                d.dispose();
            }
        );
    });

    test('Ghost Text', async () => {
        await withAsyncTestCodeEditorAndInlineCompletionsModel(
            '',
            {
                fakeClock: true,
                provider,
                suggest: { preview: true },
                quickSuggestions: { other: 'on', comments: 'off', strings: 'off' }
            },
            async ({ editor, context }) => {
                context.keyboardType('h');
                const suggestController = editor.getContribution(SuggestController.ID) as SuggestController;
                suggestController.triggerSuggest();
                await timeout(1000);
                assert.deepStrictEqual(context.getAndClearViewStates(), ['', 'h[ello]']);

                context.keyboardType('.');
                await timeout(1000);
                assert.deepStrictEqual(context.getAndClearViewStates(), ['h', 'hello.[hello]']);

                suggestController.cancelSuggestWidget();

                await timeout(1000);
                assert.deepStrictEqual(context.getAndClearViewStates(), ['hello.']);
            }
        );
    });

    test('offWhenInlineCompletions: conflicting inline completion does not render over the suggest widget', async () => {
        // An inline completion that does not augment the suggest item ("hello") => a conflict.
        const inlineProvider: InlineCompletionsProvider = {
            provideInlineCompletions: () => ({ items: [{ insertText: 'hi there', range: new Range(1, 1, 1, 2) }] }),
            disposeInlineCompletions: () => {}
        };
        await withAsyncTestCodeEditorAndInlineCompletionsModel(
            '',
            {
                fakeClock: true,
                provider,
                inlineProvider,
                quickSuggestions: { other: 'offWhenInlineCompletions', comments: 'off', strings: 'off' }
            },
            async ({ editor, context, model }) => {
                context.keyboardType('h');
                const suggestController = editor.getContribution(SuggestController.ID) as SuggestController;
                suggestController.triggerSuggest();
                await model.triggerExplicitly();
                await timeout(1000);

                // Regression guard: the focused suggest item must be exposed to the inline model
                // even when quickSuggestions is offWhenInlineCompletions...
                assert.strictEqual(!!model.debugGetSelectedSuggestItem().get(), true);
                // ...so the conflicting inline completion is suppressed instead of rendered over the
                // widget: no ghost text ever shows, so the view stays at its initial empty state.
                assert.deepStrictEqual(context.getAndClearViewStates(), ['']);
            }
        );
    });
});

const provider: CompletionItemProvider = {
    _debugDisplayName: 'test',
    triggerCharacters: ['.'],
    provideCompletionItems(model, pos) {
        return asPromise(() => {
            const word = model.getWordAtPosition(pos);
            const range = word
                ? { startLineNumber: 1, startColumn: word.startColumn, endLineNumber: 1, endColumn: word.endColumn }
                : Range.fromPositions(pos);

            return {
                suggestions: [
                    {
                        insertText: 'hello',
                        kind: CompletionItemKind.Text,
                        label: 'hello',
                        range,
                        commitCharacters: ['.']
                    }
                ]
            };
        });
    }
};

async function withAsyncTestCodeEditorAndInlineCompletionsModel(
    text: string,
    options: TestCodeEditorInstantiationOptions & {
        provider?: CompletionItemProvider;
        inlineProvider?: InlineCompletionsProvider;
        fakeClock?: boolean;
        serviceCollection?: never;
    },
    callback: (args: {
        editor: ITestCodeEditor;
        editorViewModel: ViewModel;
        model: InlineCompletionsModel;
        context: GhostTextContext;
    }) => Promise<void>
): Promise<void> {
    await runWithFakedTimers({ useFakeTimers: options.fakeClock }, async () => {
        const disposableStore = new DisposableStore();

        try {
            const serviceCollection = new ServiceCollection(
                [ITelemetryService, NullTelemetryService],
                [ILogService, new NullLogService()],
                [IStorageService, disposableStore.add(new InMemoryStorageService())],
                [IKeybindingService, new MockKeybindingService()],
                [
                    IEditorWorkerService,
                    new (class extends mock<IEditorWorkerService>() {
                        override computeWordRanges() {
                            return Promise.resolve({});
                        }
                    })()
                ],
                [
                    ISuggestMemoryService,
                    new (class extends mock<ISuggestMemoryService>() {
                        override memorize(): void {}
                        override select(): number {
                            return 0;
                        }
                    })()
                ],
                [
                    IMenuService,
                    new (class extends mock<IMenuService>() {
                        override createMenu() {
                            return new (class extends mock<IMenu>() {
                                override onDidChange = Event.None;
                                override dispose() {}
                            })();
                        }
                    })()
                ],
                [ILabelService, new (class extends mock<ILabelService>() {})()],
                [IWorkspaceContextService, new (class extends mock<IWorkspaceContextService>() {})()],
                [
                    IAccessibilitySignalService,
                    new (class extends mock<IAccessibilitySignalService>() {
                        override playSignal = () => Promise.resolve();
                        override isSoundEnabled = () => false;
                    })()
                ],
                [
                    IDefaultAccountService,
                    new (class extends mock<IDefaultAccountService>() {
                        override onDidChangeDefaultAccount = Event.None;
                        override getDefaultAccount = () => Promise.resolve(null);
                        override setDefaultAccountProvider = () => {};
                    })()
                ]
            );

            if (options.provider || options.inlineProvider) {
                const languageFeaturesService = new LanguageFeaturesService();
                serviceCollection.set(ILanguageFeaturesService, languageFeaturesService);
                if (options.provider) {
                    disposableStore.add(
                        languageFeaturesService.completionProvider.register({ pattern: '**' }, options.provider)
                    );
                }
                if (options.inlineProvider) {
                    disposableStore.add(
                        languageFeaturesService.inlineCompletionsProvider.register(
                            { pattern: '**' },
                            options.inlineProvider
                        )
                    );
                }
            }

            await withAsyncTestCodeEditor(
                text,
                { ...options, serviceCollection },
                async (editor, editorViewModel, instantiationService) => {
                    instantiationService.stubInstance(InlineSuggestionsView, { dispose: () => {} });
                    editor.registerAndInstantiateContribution(SuggestController.ID, SuggestController);
                    editor.registerAndInstantiateContribution(
                        InlineCompletionsController.ID,
                        InlineCompletionsController
                    );
                    const model = InlineCompletionsController.get(editor)?.model.get();
                    assert.ok(model);

                    const context = new GhostTextContext(model, editor);
                    await callback({ editor, editorViewModel, model, context });
                    context.dispose();
                }
            );
        } finally {
            disposableStore.dispose();
            ModifierKeyEmitter.disposeInstance();
        }
    });
}
