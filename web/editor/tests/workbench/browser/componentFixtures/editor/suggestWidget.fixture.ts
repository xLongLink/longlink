/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '@vswork/core/common/event.js';
import { FuzzyScoreOptions } from '@vswork/core/common/filters.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { EditorExtensionsRegistry } from '@vswork/editor/browser/editorExtensions.js';
import {
    CodeEditorWidget,
    ICodeEditorWidgetOptions
} from '@vswork/editor/browser/widget/codeEditor/codeEditorWidget.js';
import { EditorOption, IEditorOptions } from '@vswork/editor/common/config/editorOptions.js';
import { CompletionItemKind, CompletionList } from '@vswork/editor/common/languages.js';
import { CompletionModel, LineContext } from '@vswork/editor/contrib/suggest/browser/completionModel.js';
import { CompletionItem } from '@vswork/editor/contrib/suggest/browser/suggest.js';
import { SuggestController } from '@vswork/editor/contrib/suggest/browser/suggestController.js';
import { ISuggestMemoryService } from '@vswork/editor/contrib/suggest/browser/suggestMemory.js';
import { WordDistance } from '@vswork/editor/contrib/suggest/browser/wordDistance.js';
import { IMenuChangeEvent, IMenuService } from '@vswork/platform/actions/common/actions.js';
import {
    InMemoryStorageService,
    IStorageService,
    StorageScope,
    StorageTarget
} from '@vswork/platform/storage/common/storage.js';

import {
    ComponentFixtureContext,
    createEditorServices,
    createTextModel,
    defineComponentFixture,
    defineThemedFixtureGroup
} from '@web/editor/tests/workbench/browser/componentFixtures/fixtureUtils.js';

// CSS imports for the suggest widget
import '@vswork/editor/contrib/suggest/browser/media/suggest.css';
import '@vswork/editor/contrib/symbolIcons/browser/symbolIcons.js';
import '@vswork/ui/base/codicons/codiconStyles.js';

interface SuggestFixtureOptions extends ComponentFixtureContext {
    code: string;
    cursorLine: number;
    cursorColumn: number;
    completions: CompletionList;
    width?: string;
    height?: string;
    editorOptions?: IEditorOptions;
    showDetails?: boolean;
}

function renderSuggestWidget(options: SuggestFixtureOptions): void {
    const { container, disposableStore, theme } = options;
    container.style.width = options.width ?? '500px';
    container.style.height = options.height ?? '300px';
    container.style.border = '1px solid var(--vscode-editorWidget-border)';

    const storageService = options.showDetails ? disposableStore.add(new InMemoryStorageService()) : undefined;
    storageService?.store('expandSuggestionDocs', true, StorageScope.PROFILE, StorageTarget.USER);

    const instantiationService = createEditorServices(disposableStore, {
        colorTheme: theme,
        additionalServices: (reg) => {
            reg.defineInstance(
                ISuggestMemoryService,
                new (class extends mock<ISuggestMemoryService>() {
                    override memorize(): void {}
                    override select(): number {
                        return 0;
                    }
                })()
            );
            reg.defineInstance(
                IMenuService,
                new (class extends mock<IMenuService>() {
                    override createMenu() {
                        return {
                            onDidChange: new Emitter<IMenuChangeEvent>().event,
                            getActions: () => [],
                            dispose: () => {}
                        };
                    }
                })()
            );
            if (storageService) {
                reg.defineInstance(IStorageService, storageService);
            }
        }
    });

    const textModel = disposableStore.add(
        createTextModel(instantiationService, options.code, URI.parse('inmemory://suggest-fixture.ts'), 'typescript')
    );

    const editorWidgetOptions: ICodeEditorWidgetOptions = {
        contributions: EditorExtensionsRegistry.getEditorContributions()
    };

    const editor = disposableStore.add(
        instantiationService.createInstance(
            CodeEditorWidget,
            container,
            {
                automaticLayout: true,
                minimap: { enabled: false },
                lineNumbers: 'on',
                scrollBeyondLastLine: false,
                fontSize: 14,
                cursorBlinking: 'solid',
                suggest: { showIcons: true, showStatusBar: true },
                ...options.editorOptions
            },
            editorWidgetOptions
        )
    );

    editor.setModel(textModel);
    const position = { lineNumber: options.cursorLine, column: options.cursorColumn };
    editor.setPosition(position);
    options.focus(editor);

    const controller = SuggestController.get(editor)!;
    const widget = controller.widget.value;

    const completionList = options.completions;
    const provider = { _debugDisplayName: 'suggestFixture', provideCompletionItems: () => completionList };
    const items = completionList.suggestions.map((s) => new CompletionItem(position, s, completionList, provider));

    const lineContent = textModel.getLineContent(position.lineNumber);
    const leadingLineContent = lineContent.substring(0, position.column - 1);

    const completionModel = new CompletionModel(
        items,
        position.column,
        new LineContext(leadingLineContent, 0),
        WordDistance.None,
        editor.getOption(EditorOption.suggest),
        FuzzyScoreOptions.default
    );

    widget.showSuggestions(completionModel, 0, false, false, false);
}

const typescriptCompletions: CompletionList = {
    suggestions: [
        {
            label: 'addEventListener',
            kind: CompletionItemKind.Method,
            insertText: 'addEventListener',
            range: { startLineNumber: 3, startColumn: 10, endLineNumber: 3, endColumn: 10 },
            detail: '(method) addEventListener(type: string, listener: EventListener): void',
            documentation: 'Registers an event listener on the element.'
        },
        {
            label: 'appendChild',
            kind: CompletionItemKind.Method,
            insertText: 'appendChild',
            range: { startLineNumber: 3, startColumn: 10, endLineNumber: 3, endColumn: 10 },
            detail: '(method) appendChild(node: Node): Node'
        },
        {
            label: 'attributes',
            kind: CompletionItemKind.Property,
            insertText: 'attributes',
            range: { startLineNumber: 3, startColumn: 10, endLineNumber: 3, endColumn: 10 }
        },
        {
            label: 'blur',
            kind: CompletionItemKind.Method,
            insertText: 'blur',
            range: { startLineNumber: 3, startColumn: 10, endLineNumber: 3, endColumn: 10 },
            detail: '(method) blur(): void'
        },
        {
            label: 'childElementCount',
            kind: CompletionItemKind.Property,
            insertText: 'childElementCount',
            range: { startLineNumber: 3, startColumn: 10, endLineNumber: 3, endColumn: 10 }
        },
        {
            label: 'children',
            kind: CompletionItemKind.Property,
            insertText: 'children',
            range: { startLineNumber: 3, startColumn: 10, endLineNumber: 3, endColumn: 10 }
        },
        {
            label: 'classList',
            kind: CompletionItemKind.Property,
            insertText: 'classList',
            range: { startLineNumber: 3, startColumn: 10, endLineNumber: 3, endColumn: 10 }
        },
        {
            label: 'className',
            kind: CompletionItemKind.Property,
            insertText: 'className',
            range: { startLineNumber: 3, startColumn: 10, endLineNumber: 3, endColumn: 10 }
        },
        {
            label: 'click',
            kind: CompletionItemKind.Method,
            insertText: 'click',
            range: { startLineNumber: 3, startColumn: 10, endLineNumber: 3, endColumn: 10 },
            detail: '(method) click(): void'
        },
        {
            label: 'cloneNode',
            kind: CompletionItemKind.Method,
            insertText: 'cloneNode',
            range: { startLineNumber: 3, startColumn: 10, endLineNumber: 3, endColumn: 10 },
            detail: '(method) cloneNode(deep?: boolean): Node'
        },
        {
            label: 'closest',
            kind: CompletionItemKind.Method,
            insertText: 'closest',
            range: { startLineNumber: 3, startColumn: 10, endLineNumber: 3, endColumn: 10 },
            detail: '(method) closest(selectors: string): Element | null'
        },
        {
            label: 'contains',
            kind: CompletionItemKind.Method,
            insertText: 'contains',
            range: { startLineNumber: 3, startColumn: 10, endLineNumber: 3, endColumn: 10 },
            detail: '(method) contains(other: Node | null): boolean'
        }
    ]
};

const mixedKindCompletions: CompletionList = {
    suggestions: [
        {
            label: 'MyClass',
            kind: CompletionItemKind.Class,
            insertText: 'MyClass',
            range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 },
            detail: 'class MyClass'
        },
        {
            label: 'myFunction',
            kind: CompletionItemKind.Function,
            insertText: 'myFunction',
            range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 },
            detail: 'function myFunction(): void'
        },
        {
            label: 'myVariable',
            kind: CompletionItemKind.Variable,
            insertText: 'myVariable',
            range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 },
            detail: 'const myVariable: string'
        },
        {
            label: 'IMyInterface',
            kind: CompletionItemKind.Interface,
            insertText: 'IMyInterface',
            range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 },
            detail: 'interface IMyInterface'
        },
        {
            label: 'MyEnum',
            kind: CompletionItemKind.Enum,
            insertText: 'MyEnum',
            range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 },
            detail: 'enum MyEnum'
        },
        {
            label: 'MY_CONSTANT',
            kind: CompletionItemKind.Constant,
            insertText: 'MY_CONSTANT',
            range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 },
            detail: 'const MY_CONSTANT = 42'
        },
        {
            label: 'myKeyword',
            kind: CompletionItemKind.Keyword,
            insertText: 'myKeyword',
            range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 }
        },
        {
            label: 'myText',
            kind: CompletionItemKind.Text,
            insertText: 'myText',
            range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 },
            detail: 'text'
        }
    ]
};

export default defineThemedFixtureGroup(
    { path: 'editor/' },
    {
        MethodCompletions: defineComponentFixture({
            labels: { kind: 'screenshot' },
            render: (context) =>
                renderSuggestWidget({
                    ...context,
                    code: `const element = document.getElementById('app');
if (element) {
	element.
}`,
                    cursorLine: 3,
                    cursorColumn: 10,
                    completions: typescriptCompletions
                })
        }),

        MethodCompletionsWithDetails: defineComponentFixture({
            labels: { kind: 'screenshot' },
            render: (context) =>
                renderSuggestWidget({
                    ...context,
                    width: '1000px',
                    height: '400px',
                    code: `const element = document.getElementById('app');
if (element) {
	element.
}`,
                    cursorLine: 3,
                    cursorColumn: 10,
                    completions: typescriptCompletions,
                    showDetails: true
                })
        }),

        MixedKinds: defineComponentFixture({
            labels: { kind: 'screenshot' },
            render: (context) =>
                renderSuggestWidget({
                    ...context,
                    code: '',
                    cursorLine: 1,
                    cursorColumn: 1,
                    completions: mixedKindCompletions
                })
        })
    }
);
