/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { timeout } from '@vswork/core/common/async.js';
import { Event } from '@vswork/core/common/event.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { IMenu, IMenuService } from '@vswork/platform/actions/common/actions.js';
import { IEnvironmentService } from '@vswork/platform/environment/common/environment.js';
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
import { Selection } from '../../../../../../src/vs/editor/common/core/selection.js';
import { CompletionItemKind } from '../../../../../../src/vs/editor/common/languages.js';
import { TextModel } from '../../../../../../src/vs/editor/common/model/textModel.js';
import { IEditorWorkerService } from '../../../../../../src/vs/editor/common/services/editorWorker.js';
import { ILanguageFeaturesService } from '../../../../../../src/vs/editor/common/services/languageFeatures.js';
import { LanguageFeaturesService } from '../../../../../../src/vs/editor/common/services/languageFeaturesService.js';
import { DeleteLinesAction } from '../../../../../../src/vs/editor/contrib/linesOperations/browser/linesOperations.js';
import { SuggestController } from '../../../../../../src/vs/editor/contrib/suggest/browser/suggestController.js';
import { ISuggestMemoryService } from '../../../../../../src/vs/editor/contrib/suggest/browser/suggestMemory.js';
import { createTestCodeEditor, ITestCodeEditor } from '../../../browser/testCodeEditor.js';
import { createTextModel } from '../../../common/testTextModel.js';

suite('SuggestController', function () {
    const disposables = new DisposableStore();

    let controller: SuggestController;
    let editor: ITestCodeEditor;
    let model: TextModel;
    const languageFeaturesService = new LanguageFeaturesService();

    teardown(function () {
        disposables.clear();
    });

    // ensureNoDisposablesAreLeakedInTestSuite();

    setup(function () {
        const serviceCollection = new ServiceCollection(
            [ILanguageFeaturesService, languageFeaturesService],
            [ITelemetryService, NullTelemetryService],
            [ILogService, new NullLogService()],
            [IStorageService, disposables.add(new InMemoryStorageService())],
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
                IEnvironmentService,
                new (class extends mock<IEnvironmentService>() {
                    override isBuilt: boolean = true;
                    override isExtensionDevelopment: boolean = false;
                })()
            ]
        );

        model = disposables.add(
            createTextModel('', undefined, undefined, URI.from({ scheme: 'test-ctrl', path: '/path.tst' }))
        );
        editor = disposables.add(createTestCodeEditor(model, { serviceCollection }));

        controller = editor.registerAndInstantiateContribution(SuggestController.ID, SuggestController);
    });

    test('completion replaces matching prefixes at each cursor and preserves literal text', async function () {
        disposables.add(
            languageFeaturesService.completionProvider.register(
                { scheme: 'test-ctrl' },
                {
                    _debugDisplayName: 'test',
                    provideCompletionItems() {
                        return {
                            suggestions: [
                                {
                                    kind: CompletionItemKind.Text,
                                    label: 'price',
                                    insertText: 'price = $1',
                                    range: new Range(1, 1, 1, 3)
                                }
                            ]
                        };
                    }
                }
            )
        );
        editor.setValue('pr\npr\nx ');
        editor.setSelections([new Selection(1, 3, 1, 3), new Selection(2, 3, 2, 3), new Selection(3, 3, 3, 3)]);
        const suggested = Event.toPromise(controller.model.onDidSuggest);
        controller.triggerSuggest();
        await suggested;
        controller.acceptSelectedSuggestion(false, false);
        assert.strictEqual(editor.getValue(), 'price = $1\nprice = $1\nx price = $1');
        await model.undo();
        assert.strictEqual(editor.getValue(), 'pr\npr\nx ');
    });

    test('postfix completion reports incorrect position #86984', async function () {
        disposables.add(
            languageFeaturesService.completionProvider.register(
                { scheme: 'test-ctrl' },
                {
                    _debugDisplayName: 'test',
                    provideCompletionItems(_doc, _pos) {
                        return {
                            suggestions: [
                                {
                                    kind: CompletionItemKind.Text,
                                    label: 'let',
                                    insertText: 'let name = foo',
                                    range: { startLineNumber: 1, startColumn: 9, endLineNumber: 1, endColumn: 11 },
                                    additionalTextEdits: [
                                        {
                                            text: '',
                                            range: {
                                                startLineNumber: 1,
                                                startColumn: 5,
                                                endLineNumber: 1,
                                                endColumn: 9
                                            }
                                        }
                                    ]
                                }
                            ]
                        };
                    }
                }
            )
        );

        editor.setValue('    foo.le');
        editor.setSelection(new Selection(1, 11, 1, 11));

        // trigger
        const p1 = Event.toPromise(controller.model.onDidSuggest);
        controller.triggerSuggest();
        await p1;

        //
        const p2 = Event.toPromise(controller.model.onDidCancel);
        controller.acceptSelectedSuggestion(false, false);
        await p2;

        assert.strictEqual(editor.getValue(), '    let name = foo');
    });

    test('use additionalTextEdits sync when possible', async function () {
        disposables.add(
            languageFeaturesService.completionProvider.register(
                { scheme: 'test-ctrl' },
                {
                    _debugDisplayName: 'test',
                    provideCompletionItems(doc, pos) {
                        return {
                            suggestions: [
                                {
                                    kind: CompletionItemKind.Text,
                                    label: 'let',
                                    insertText: 'hello',
                                    range: Range.fromPositions(pos),
                                    additionalTextEdits: [
                                        {
                                            text: 'I came sync',
                                            range: {
                                                startLineNumber: 1,
                                                startColumn: 1,
                                                endLineNumber: 1,
                                                endColumn: 1
                                            }
                                        }
                                    ]
                                }
                            ]
                        };
                    },
                    resolveCompletionItem(item) {
                        return Promise.resolve(item);
                    }
                }
            )
        );

        editor.setValue('hello\nhallo');
        editor.setSelection(new Selection(2, 6, 2, 6));

        // trigger
        const p1 = Event.toPromise(controller.model.onDidSuggest);
        controller.triggerSuggest();
        await p1;

        //
        const p2 = Event.toPromise(controller.model.onDidCancel);
        controller.acceptSelectedSuggestion(false, false);
        await p2;

        // insertText happens sync!
        assert.strictEqual(editor.getValue(), 'I came synchello\nhallohello');
    });

    test('resolve additionalTextEdits async when needed', async function () {
        let resolveCallCount = 0;

        disposables.add(
            languageFeaturesService.completionProvider.register(
                { scheme: 'test-ctrl' },
                {
                    _debugDisplayName: 'test',
                    provideCompletionItems(doc, pos) {
                        return {
                            suggestions: [
                                {
                                    kind: CompletionItemKind.Text,
                                    label: 'let',
                                    insertText: 'hello',
                                    range: Range.fromPositions(pos)
                                }
                            ]
                        };
                    },
                    async resolveCompletionItem(item) {
                        resolveCallCount += 1;
                        await timeout(10);
                        item.additionalTextEdits = [
                            {
                                text: 'I came late',
                                range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 }
                            }
                        ];
                        return item;
                    }
                }
            )
        );

        editor.setValue('hello\nhallo');
        editor.setSelection(new Selection(2, 6, 2, 6));

        // trigger
        const p1 = Event.toPromise(controller.model.onDidSuggest);
        controller.triggerSuggest();
        await p1;

        //
        const p2 = Event.toPromise(controller.model.onDidCancel);
        controller.acceptSelectedSuggestion(false, false);
        await p2;

        // insertText happens sync!
        assert.strictEqual(editor.getValue(), 'hello\nhallohello');
        assert.strictEqual(resolveCallCount, 1);

        // additional edits happened after a litte wait
        await timeout(20);
        assert.strictEqual(editor.getValue(), 'I came latehello\nhallohello');

        // single undo stop
        await editor.getModel()?.undo();
        assert.strictEqual(editor.getValue(), 'hello\nhallo');
    });

    test('resolve additionalTextEdits async when needed (typing)', async function () {
        let resolveCallCount = 0;
        let resolve: () => void = () => {};
        disposables.add(
            languageFeaturesService.completionProvider.register(
                { scheme: 'test-ctrl' },
                {
                    _debugDisplayName: 'test',
                    provideCompletionItems(doc, pos) {
                        return {
                            suggestions: [
                                {
                                    kind: CompletionItemKind.Text,
                                    label: 'let',
                                    insertText: 'hello',
                                    range: Range.fromPositions(pos)
                                }
                            ]
                        };
                    },
                    async resolveCompletionItem(item) {
                        resolveCallCount += 1;
                        await new Promise<void>((_resolve) => {
                            resolve = _resolve;
                        });
                        item.additionalTextEdits = [
                            {
                                text: 'I came late',
                                range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 }
                            }
                        ];
                        return item;
                    }
                }
            )
        );

        editor.setValue('hello\nhallo');
        editor.setSelection(new Selection(2, 6, 2, 6));

        // trigger
        const p1 = Event.toPromise(controller.model.onDidSuggest);
        controller.triggerSuggest();
        await p1;

        //
        const p2 = Event.toPromise(controller.model.onDidCancel);
        controller.acceptSelectedSuggestion(false, false);
        await p2;

        // insertText happens sync!
        assert.strictEqual(editor.getValue(), 'hello\nhallohello');
        assert.strictEqual(resolveCallCount, 1);

        // additional edits happened after a litte wait
        assert.ok(editor.getSelection()?.equalsSelection(new Selection(2, 11, 2, 11)));
        editor.trigger('test', 'type', { text: 'TYPING' });

        assert.strictEqual(editor.getValue(), 'hello\nhallohelloTYPING');

        resolve();
        await timeout(10);
        assert.strictEqual(editor.getValue(), 'I came latehello\nhallohelloTYPING');
        assert.ok(editor.getSelection()?.equalsSelection(new Selection(2, 17, 2, 17)));
    });

    // additional edit come late and are AFTER the selection -> cancel
    test('resolve additionalTextEdits async when needed (simple conflict)', async function () {
        let resolveCallCount = 0;
        let resolve: () => void = () => {};
        disposables.add(
            languageFeaturesService.completionProvider.register(
                { scheme: 'test-ctrl' },
                {
                    _debugDisplayName: 'test',
                    provideCompletionItems(doc, pos) {
                        return {
                            suggestions: [
                                {
                                    kind: CompletionItemKind.Text,
                                    label: 'let',
                                    insertText: 'hello',
                                    range: Range.fromPositions(pos)
                                }
                            ]
                        };
                    },
                    async resolveCompletionItem(item) {
                        resolveCallCount += 1;
                        await new Promise<void>((_resolve) => {
                            resolve = _resolve;
                        });
                        item.additionalTextEdits = [
                            {
                                text: 'I came late',
                                range: { startLineNumber: 1, startColumn: 6, endLineNumber: 1, endColumn: 6 }
                            }
                        ];
                        return item;
                    }
                }
            )
        );

        editor.setValue('');
        editor.setSelection(new Selection(1, 1, 1, 1));

        // trigger
        const p1 = Event.toPromise(controller.model.onDidSuggest);
        controller.triggerSuggest();
        await p1;

        //
        const p2 = Event.toPromise(controller.model.onDidCancel);
        controller.acceptSelectedSuggestion(false, false);
        await p2;

        // insertText happens sync!
        assert.strictEqual(editor.getValue(), 'hello');
        assert.strictEqual(resolveCallCount, 1);

        resolve();
        await timeout(10);
        assert.strictEqual(editor.getValue(), 'hello');
    });

    // additional edit come late and are AFTER the position at which the user typed -> cancelled
    test('resolve additionalTextEdits async when needed (conflict)', async function () {
        let resolveCallCount = 0;
        let resolve: () => void = () => {};
        disposables.add(
            languageFeaturesService.completionProvider.register(
                { scheme: 'test-ctrl' },
                {
                    _debugDisplayName: 'test',
                    provideCompletionItems(doc, pos) {
                        return {
                            suggestions: [
                                {
                                    kind: CompletionItemKind.Text,
                                    label: 'let',
                                    insertText: 'hello',
                                    range: Range.fromPositions(pos)
                                }
                            ]
                        };
                    },
                    async resolveCompletionItem(item) {
                        resolveCallCount += 1;
                        await new Promise<void>((_resolve) => {
                            resolve = _resolve;
                        });
                        item.additionalTextEdits = [
                            {
                                text: 'I came late',
                                range: { startLineNumber: 1, startColumn: 2, endLineNumber: 1, endColumn: 2 }
                            }
                        ];
                        return item;
                    }
                }
            )
        );

        editor.setValue('hello\nhallo');
        editor.setSelection(new Selection(2, 6, 2, 6));

        // trigger
        const p1 = Event.toPromise(controller.model.onDidSuggest);
        controller.triggerSuggest();
        await p1;

        //
        const p2 = Event.toPromise(controller.model.onDidCancel);
        controller.acceptSelectedSuggestion(false, false);
        await p2;

        // insertText happens sync!
        assert.strictEqual(editor.getValue(), 'hello\nhallohello');
        assert.strictEqual(resolveCallCount, 1);

        // additional edits happened after a litte wait
        editor.setSelection(new Selection(1, 1, 1, 1));
        editor.trigger('test', 'type', { text: 'TYPING' });

        assert.strictEqual(editor.getValue(), 'TYPINGhello\nhallohello');

        resolve();
        await timeout(10);
        assert.strictEqual(editor.getValue(), 'TYPINGhello\nhallohello');
        assert.ok(editor.getSelection()?.equalsSelection(new Selection(1, 7, 1, 7)));
    });

    test('resolve additionalTextEdits async when needed (cancel)', async function () {
        const resolve: (() => void)[] = [];
        disposables.add(
            languageFeaturesService.completionProvider.register(
                { scheme: 'test-ctrl' },
                {
                    _debugDisplayName: 'test',
                    provideCompletionItems(doc, pos) {
                        return {
                            suggestions: [
                                {
                                    kind: CompletionItemKind.Text,
                                    label: 'let',
                                    insertText: 'hello',
                                    range: Range.fromPositions(pos)
                                },
                                {
                                    kind: CompletionItemKind.Text,
                                    label: 'let',
                                    insertText: 'hallo',
                                    range: Range.fromPositions(pos)
                                }
                            ]
                        };
                    },
                    async resolveCompletionItem(item) {
                        await new Promise<void>((_resolve) => {
                            resolve.push(_resolve);
                        });
                        item.additionalTextEdits = [
                            {
                                text: 'additionalTextEdits',
                                range: { startLineNumber: 1, startColumn: 2, endLineNumber: 1, endColumn: 2 }
                            }
                        ];
                        return item;
                    }
                }
            )
        );

        editor.setValue('abc');
        editor.setSelection(new Selection(1, 1, 1, 1));

        // trigger
        const p1 = Event.toPromise(controller.model.onDidSuggest);
        controller.triggerSuggest();
        await p1;

        //
        const p2 = Event.toPromise(controller.model.onDidCancel);
        controller.acceptSelectedSuggestion(true, false);
        await p2;

        // insertText happens sync!
        assert.strictEqual(editor.getValue(), 'helloabc');

        // next
        controller.acceptNextSuggestion();

        // resolve additional edits (MUST be cancelled)
        resolve.forEach((fn) => fn);
        resolve.length = 0;
        await timeout(10);

        // next suggestion used
        assert.strictEqual(editor.getValue(), 'halloabc');
    });

    test('Completion edits are applied inconsistently when additionalTextEdits and textEdit start at the same offset #143888', async function () {
        disposables.add(
            languageFeaturesService.completionProvider.register(
                { scheme: 'test-ctrl' },
                {
                    _debugDisplayName: 'test',
                    provideCompletionItems(doc, pos) {
                        return {
                            suggestions: [
                                {
                                    kind: CompletionItemKind.Text,
                                    label: 'MyClassName',
                                    insertText: 'MyClassName',
                                    range: Range.fromPositions(pos),
                                    additionalTextEdits: [
                                        { range: Range.fromPositions(pos), text: 'import "my_class.txt";\n' }
                                    ]
                                }
                            ]
                        };
                    }
                }
            )
        );

        editor.setValue('');
        editor.setSelection(new Selection(1, 1, 1, 1));

        // trigger
        const p1 = Event.toPromise(controller.model.onDidSuggest);
        controller.triggerSuggest();
        await p1;

        //
        const p2 = Event.toPromise(controller.model.onDidCancel);
        controller.acceptSelectedSuggestion(true, false);
        await p2;

        // insertText happens sync!
        assert.strictEqual(editor.getValue(), 'import "my_class.txt";\nMyClassName');
    });

    test('Pressing enter on autocomplete should always apply the selected dropdown completion, not a different, hidden one #161883', async function () {
        disposables.add(
            languageFeaturesService.completionProvider.register(
                { scheme: 'test-ctrl' },
                {
                    _debugDisplayName: 'test',
                    provideCompletionItems(doc, pos) {
                        const word = doc.getWordUntilPosition(pos);
                        const range = new Range(pos.lineNumber, word.startColumn, pos.lineNumber, word.endColumn);

                        return {
                            suggestions: [
                                {
                                    kind: CompletionItemKind.Text,
                                    label: 'filterBankSize',
                                    insertText: 'filterBankSize',
                                    sortText: 'a',
                                    range
                                },
                                {
                                    kind: CompletionItemKind.Text,
                                    label: 'filter',
                                    insertText: 'filter',
                                    sortText: 'b',
                                    range
                                }
                            ]
                        };
                    }
                }
            )
        );

        editor.setValue('filte');
        editor.setSelection(new Selection(1, 6, 1, 6));

        const p1 = Event.toPromise(controller.model.onDidSuggest);
        controller.triggerSuggest();

        const { completionModel } = await p1;
        assert.strictEqual(completionModel.items.length, 2);

        const [first, second] = completionModel.items;
        assert.strictEqual(first.textLabel, 'filterBankSize');
        assert.strictEqual(second.textLabel, 'filter');

        assert.deepStrictEqual(editor.getSelection(), new Selection(1, 6, 1, 6));
        editor.trigger('keyboard', 'type', { text: 'r' }); // now filter "overtakes" filterBankSize because it is fully matched
        assert.deepStrictEqual(editor.getSelection(), new Selection(1, 7, 1, 7));

        controller.acceptSelectedSuggestion(false, false);
        assert.strictEqual(editor.getValue(), 'filter');
    });

    test('Fast autocomple typing selects the previous autocomplete suggestion, #71795', async function () {
        disposables.add(
            languageFeaturesService.completionProvider.register(
                { scheme: 'test-ctrl' },
                {
                    _debugDisplayName: 'test',
                    provideCompletionItems(doc, pos) {
                        const word = doc.getWordUntilPosition(pos);
                        const range = new Range(pos.lineNumber, word.startColumn, pos.lineNumber, word.endColumn);

                        return {
                            suggestions: [
                                { kind: CompletionItemKind.Text, label: 'false', insertText: 'false', range },
                                { kind: CompletionItemKind.Text, label: 'float', insertText: 'float', range },
                                { kind: CompletionItemKind.Text, label: 'for', insertText: 'for', range },
                                { kind: CompletionItemKind.Text, label: 'foreach', insertText: 'foreach', range }
                            ]
                        };
                    }
                }
            )
        );

        editor.setValue('f');
        editor.setSelection(new Selection(1, 2, 1, 2));

        const p1 = Event.toPromise(controller.model.onDidSuggest);
        controller.triggerSuggest();

        const { completionModel } = await p1;
        assert.strictEqual(completionModel.items.length, 4);

        const [first, second, third, fourth] = completionModel.items;
        assert.strictEqual(first.textLabel, 'false');
        assert.strictEqual(second.textLabel, 'float');
        assert.strictEqual(third.textLabel, 'for');
        assert.strictEqual(fourth.textLabel, 'foreach');

        assert.deepStrictEqual(editor.getSelection(), new Selection(1, 2, 1, 2));
        editor.trigger('keyboard', 'type', { text: 'o' }); // filters`false` and `float`
        assert.deepStrictEqual(editor.getSelection(), new Selection(1, 3, 1, 3));

        controller.acceptSelectedSuggestion(false, false);
        assert.strictEqual(editor.getValue(), 'for');
    });

    test.skip('Suggest widget gets orphaned in editor #187779', async function () {
        disposables.add(
            languageFeaturesService.completionProvider.register(
                { scheme: 'test-ctrl' },
                {
                    _debugDisplayName: 'test',
                    provideCompletionItems(doc, pos) {
                        const word = doc.getLineContent(pos.lineNumber);
                        const range = new Range(pos.lineNumber, 1, pos.lineNumber, pos.column);

                        return {
                            suggestions: [{ kind: CompletionItemKind.Text, label: word, insertText: word, range }]
                        };
                    }
                }
            )
        );

        editor.setValue(`console.log(example.)\nconsole.log(EXAMPLE.not)`);
        editor.setSelection(new Selection(1, 21, 1, 21));

        const p1 = Event.toPromise(controller.model.onDidSuggest);
        controller.triggerSuggest();

        await p1;

        const p2 = Event.toPromise(controller.model.onDidCancel);
        new DeleteLinesAction().run(null!, editor);

        await p2;
    });

    test('Ranges where additionalTextEdits are applied are not appropriate when characters are typed #177591', async function () {
        disposables.add(
            languageFeaturesService.completionProvider.register(
                { scheme: 'test-ctrl' },
                {
                    _debugDisplayName: 'test',
                    provideCompletionItems(doc, pos) {
                        return {
                            suggestions: [
                                {
                                    kind: CompletionItemKind.Text,
                                    label: 'aaa',
                                    insertText: 'aaa',
                                    range: Range.fromPositions(pos),
                                    additionalTextEdits: [{ range: Range.fromPositions(pos.delta(0, 10)), text: 'aaa' }]
                                }
                            ]
                        };
                    }
                }
            )
        );

        {
            // PART1 - no typing
            editor.setValue(`123456789123456789`);
            editor.setSelection(new Selection(1, 1, 1, 1));
            const p1 = Event.toPromise(controller.model.onDidSuggest);
            controller.triggerSuggest();

            const e = await p1;
            assert.strictEqual(e.completionModel.items.length, 1);
            assert.strictEqual(e.completionModel.items[0].textLabel, 'aaa');

            controller.acceptSelectedSuggestion(false, false);

            assert.strictEqual(editor.getValue(), 'aaa1234567891aaa23456789');
        }

        {
            // PART2 - typing
            editor.setValue(`123456789123456789`);
            editor.setSelection(new Selection(1, 1, 1, 1));
            const p1 = Event.toPromise(controller.model.onDidSuggest);
            controller.triggerSuggest();

            const e = await p1;
            assert.strictEqual(e.completionModel.items.length, 1);
            assert.strictEqual(e.completionModel.items[0].textLabel, 'aaa');

            editor.trigger('keyboard', 'type', { text: 'aa' });

            controller.acceptSelectedSuggestion(false, false);

            assert.strictEqual(editor.getValue(), 'aaa1234567891aaa23456789');
        }
    });

    test.skip('[Bug] "No suggestions" persists while typing if the completion helper is set to return an empty list for empty content#3557', async function () {
        let requestCount = 0;

        disposables.add(
            languageFeaturesService.completionProvider.register(
                { scheme: 'test-ctrl' },
                {
                    _debugDisplayName: 'test',
                    provideCompletionItems(doc, pos) {
                        requestCount += 1;

                        if (requestCount === 1) {
                            return undefined;
                        }

                        return {
                            suggestions: [
                                {
                                    kind: CompletionItemKind.Text,
                                    label: 'foo',
                                    insertText: 'foo',
                                    range: new Range(pos.lineNumber, 1, pos.lineNumber, pos.column)
                                }
                            ]
                        };
                    }
                }
            )
        );

        const p1 = Event.toPromise(controller.model.onDidSuggest);
        controller.triggerSuggest();

        const e1 = await p1;
        assert.strictEqual(e1.completionModel.items.length, 0);
        assert.strictEqual(requestCount, 1);

        const p2 = Event.toPromise(controller.model.onDidSuggest);
        editor.trigger('keyboard', 'type', { text: 'f' });

        const e2 = await p2;
        assert.strictEqual(e2.completionModel.items.length, 1);
        assert.strictEqual(requestCount, 2);
    });
});
