import assert from 'assert';

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { Position } from '../../../../../../src/vs/editor/common/core/position.js';
import { Range } from '../../../../../../src/vs/editor/common/core/range.js';
import { LanguageFeatureRegistry } from '../../../../../../src/vs/editor/common/languageFeatureRegistry.js';
import { CompletionItemKind, CompletionItemProvider } from '../../../../../../src/vs/editor/common/languages.js';
import { TextModel } from '../../../../../../src/vs/editor/common/model/textModel.js';
import { CompletionOptions, provideSuggestionItems } from '../../../../../../src/vs/editor/contrib/suggest/browser/suggest.js';
import { createTextModel } from '../../../common/testTextModel.js';

suite('Suggest', function () {
    let model: TextModel;
    let registration: IDisposable;
    let registry: LanguageFeatureRegistry<CompletionItemProvider>;

    setup(function () {
        registry = new LanguageFeatureRegistry();
        model = createTextModel('FOO\nbarBAR\nfoo', undefined, undefined, URI.parse('foo:bar/path'));
        registration = registry.register(
            { pattern: 'bar/path', scheme: 'foo' },
            {
                _debugDisplayName: 'test',
                provideCompletionItems(_doc, pos) {
                    return {
                        incomplete: false,
                        suggestions: [
                            {
                                label: 'aaa',
                                kind: CompletionItemKind.Text,
                                insertText: 'aaa',
                                range: Range.fromPositions(pos)
                            },
                            {
                                label: 'zzz',
                                kind: CompletionItemKind.Text,
                                insertText: 'zzz',
                                range: Range.fromPositions(pos)
                            },
                            {
                                label: 'fff',
                                kind: CompletionItemKind.Property,
                                insertText: 'fff',
                                range: Range.fromPositions(pos)
                            }
                        ]
                    };
                }
            }
        );
    });

    teardown(() => {
        registration.dispose();
        model.dispose();
    });

    ensureNoDisposablesAreLeakedInTestSuite();

    test('sort by label', async function () {
        const { items, disposable } = await provideSuggestionItems(
            registry,
            model,
            new Position(1, 1),
            new CompletionOptions()
        );
        assert.strictEqual(items.length, 3);
        assert.strictEqual(items[0].completion.label, 'aaa');
        assert.strictEqual(items[1].completion.label, 'fff');
        assert.strictEqual(items[2].completion.label, 'zzz');
        disposable.dispose();
    });

    test('filter by kind', async function () {
        const { items, disposable } = await provideSuggestionItems(
            registry,
            model,
            new Position(1, 1),
            new CompletionOptions(new Set<CompletionItemKind>().add(CompletionItemKind.Text))
        );
        assert.strictEqual(items.length, 1);
        assert.strictEqual(items[0].completion.label, 'fff');
        disposable.dispose();
    });

    test('only from', function (callback) {
        const foo: CompletionItemProvider = {
            _debugDisplayName: 'foo',
            triggerCharacters: [],
            provideCompletionItems(_model, position) {
                return {
                    incomplete: false,
                    suggestions: [
                        {
                            label: 'jjj',
                            kind: CompletionItemKind.Property,
                            range: Range.fromPositions(position),
                            insertText: 'jjj'
                        }
                    ]
                };
            }
        };
        const registration = registry.register({ pattern: 'bar/path', scheme: 'foo' }, foo);

        provideSuggestionItems(
            registry,
            model,
            new Position(1, 1),
            new CompletionOptions(undefined, new Set<CompletionItemProvider>().add(foo))
        )
            .then(({ items, disposable }) => {
                registration.dispose();

                assert.strictEqual(items.length, 1);
                assert.ok(items[0].provider === foo);
                disposable.dispose();
                callback();
            })
            .catch(onUnexpectedError);
    });

    test('Ctrl+space completions stopped working with the latest Insiders, #97650', async function () {
        const foo = new (class implements CompletionItemProvider {
            _debugDisplayName = 'test';
            triggerCharacters = [];

            provideCompletionItems() {
                return {
                    suggestions: [
                        {
                            label: 'one',
                            kind: CompletionItemKind.Class,
                            insertText: 'one',
                            range: { insert: new Range(0, 0, 0, 0), replace: new Range(0, 0, 0, 10) }
                        },
                        {
                            label: 'two',
                            kind: CompletionItemKind.Class,
                            insertText: 'two',
                            range: { insert: new Range(0, 0, 0, 0), replace: new Range(0, 1, 0, 10) }
                        }
                    ]
                };
            }
        })();

        const registration = registry.register({ pattern: 'bar/path', scheme: 'foo' }, foo);
        const { items, disposable } = await provideSuggestionItems(
            registry,
            model,
            new Position(0, 0),
            new CompletionOptions(undefined, new Set<CompletionItemProvider>().add(foo))
        );
        registration.dispose();

        assert.strictEqual(items.length, 2);
        const [a, b] = items;

        assert.strictEqual(a.completion.label, 'one');
        assert.strictEqual(a.isInvalid, false);
        assert.strictEqual(b.completion.label, 'two');
        assert.strictEqual(b.isInvalid, true);
        disposable.dispose();
    });
});
