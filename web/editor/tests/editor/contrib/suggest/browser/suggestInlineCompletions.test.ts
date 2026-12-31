/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { Position } from '../../../../../../src/vs/editor/common/core/position.js';
import { Range } from '../../../../../../src/vs/editor/common/core/range.js';
import {
    CompletionContext,
    CompletionItem,
    CompletionItemKind,
    CompletionItemProvider,
    CompletionList,
    InlineCompletionContext,
    InlineCompletionTriggerKind,
    ProviderResult
} from '../../../../../../src/vs/editor/common/languages.js';
import { ITextModel } from '../../../../../../src/vs/editor/common/model.js';
import { TextModel } from '../../../../../../src/vs/editor/common/model/textModel.js';
import { ILanguageFeaturesService } from '../../../../../../src/vs/editor/common/services/languageFeatures.js';
import { SuggestInlineCompletions } from '../../../../../../src/vs/editor/contrib/suggest/browser/suggestInlineCompletions.js';
import { ISuggestMemoryService } from '../../../../../../src/vs/editor/contrib/suggest/browser/suggestMemory.js';
import {
    createCodeEditorServices,
    instantiateTestCodeEditor,
    ITestCodeEditor
} from '../../../browser/testCodeEditor.js';
import { createTextModel } from '../../../common/testTextModel.js';

suite('Suggest Inline Completions', function () {
    const disposables = new DisposableStore();
    const services = new ServiceCollection([
        ISuggestMemoryService,
        new (class extends mock<ISuggestMemoryService>() {
            override select(): number {
                return 0;
            }
        })()
    ]);

    let insta: TestInstantiationService;
    let model: TextModel;
    let editor: ITestCodeEditor;

    setup(function () {
        insta = createCodeEditorServices(disposables, services);
        model = createTextModel('he', undefined, undefined, URI.from({ scheme: 'foo', path: 'foo.bar' }));
        editor = instantiateTestCodeEditor(insta, model);
        editor.updateOptions({ quickSuggestions: { comments: 'inline', strings: 'inline', other: 'inline' } });

        insta.invokeFunction((accessor) => {
            disposables.add(
                accessor.get(ILanguageFeaturesService).completionProvider.register(
                    { pattern: '*.bar', scheme: 'foo' },
                    new (class implements CompletionItemProvider {
                        _debugDisplayName = 'test';

                        triggerCharacters?: string[] | undefined;

                        provideCompletionItems(
                            model: ITextModel,
                            position: Position,
                            _context: CompletionContext,
                            _token: CancellationToken
                        ): ProviderResult<CompletionList> {
                            const word = model.getWordUntilPosition(position);
                            const range = new Range(
                                position.lineNumber,
                                word.startColumn,
                                position.lineNumber,
                                word.endColumn
                            );

                            const suggestions: CompletionItem[] = [];
                            suggestions.push({
                                insertText: 'hello',
                                label: 'hello',
                                range,
                                kind: CompletionItemKind.Class
                            });
                            suggestions.push({
                                insertText: 'hell',
                                label: 'hell',
                                range,
                                kind: CompletionItemKind.Class
                            });
                            suggestions.push({
                                insertText: 'hey',
                                label: 'hey',
                                range,
                                kind: CompletionItemKind.Text
                            });
                            return { suggestions };
                        }
                    })()
                )
            );
        });
    });

    teardown(function () {
        disposables.clear();
        model.dispose();
        editor.dispose();
    });

    ensureNoDisposablesAreLeakedInTestSuite();

    const context: InlineCompletionContext = {
        triggerKind: InlineCompletionTriggerKind.Explicit,
        selectedSuggestionInfo: undefined,
        includeInlineCompletions: true,
        includeInlineEdits: false,
        requestUuid: generateUuid(),
        requestIssuedDateTime: 0,
        earliestShownDateTime: 0
    };

    test('Aggressive inline completions when typing within line #146948', async function () {
        const completions: SuggestInlineCompletions = disposables.add(insta.createInstance(SuggestInlineCompletions));

        {
            // (1,3), end of word -> suggestions
            const result = await completions.provideInlineCompletions(
                model,
                new Position(1, 3),
                context,
                CancellationToken.None
            );
            assert.strictEqual(result?.items.length, 3);
            completions.disposeInlineCompletions(result);
        }
        {
            // (1,2), middle of word -> NO suggestions
            const result = await completions.provideInlineCompletions(
                model,
                new Position(1, 2),
                context,
                CancellationToken.None
            );
            assert.ok(result === undefined);
        }
    });
});
