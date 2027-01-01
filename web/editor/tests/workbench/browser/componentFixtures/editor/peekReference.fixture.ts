/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IPeekViewService } from '@/vs/editor/contrib/peekView/browser/peekViewService.js';
import { asPromise } from '@/vs/base/common/async.js';
import { onUnexpectedError } from '@/vs/base/common/errors.js';
import { Emitter } from '@/vs/base/common/event.js';
import { IReference } from '@/vs/base/common/lifecycle.js';
import { URI } from '@/vs/base/common/uri.js';
import { mock } from '@web/editor/tests/core/common/mock.js';
import { ICodeEditor } from '@/vs/editor/browser/editorBrowser.js';
import {
    CodeEditorWidget,
    ICodeEditorWidgetOptions
} from '@/ui/editor/widget/codeEditor/codeEditorWidget.js';
import { ITextModel } from '@/vs/editor/common/model.js';
import { IResolvedTextEditorModel, ITextModelService } from '@/vs/editor/common/services/resolverService.js';
import { LayoutData, ReferenceWidget } from '@/ui/editor/gotoSymbol/peek/referencesWidget.js';
import { ReferencesModel } from '@/vs/editor/contrib/gotoSymbol/browser/referencesModel.js';
import * as peekView from '@/ui/editor/peekView/peekView.js';
import { IListService, ListService } from '@/vs/platform/list/browser/listService.js';

import {
    ComponentFixtureContext,
    createEditorServices,
    createTextModel,
    defineComponentFixture,
    defineThemedFixtureGroup,
    registerWorkbenchServices
} from '@web/editor/tests/workbench/browser/componentFixtures/fixtureUtils.js';

import '@/ui/editor/peekView/media/peekViewWidget.css';
import '@/ui/editor/gotoSymbol/peek/referencesWidget.css';
import '@/ui/base/codicons/codiconStyles.js';

const SAMPLE_CODE = `import { readFile, writeFile } from 'fs';

function processFile(path: string): Promise<string> {
	return new Promise((resolve, reject) => {
		readFile(path, 'utf8', (err, data) => {
			if (err) {
				reject(err);
				return;
			}
			resolve(data.toUpperCase());
		});
	});
}

async function main() {
	const result = await processFile('./input.txt');
	await writeFile('./output.txt', result);
	console.log('Done processing file');
}

main();
`;

function renderPeekReference({ container, disposableStore, theme, focus }: ComponentFixtureContext): void {
    container.style.width = '700px';
    container.style.height = '400px';
    container.style.border = '1px solid var(--vscode-editorWidget-border)';

    const uri = URI.parse('inmemory://peek-fixture.ts');

    // Store text model reference for the mock service
    const fixtureTextModel: { value: ITextModel | undefined } = { value: undefined };

    const instantiationService = createEditorServices(disposableStore, {
        colorTheme: theme,
        additionalServices: (reg) => {
            registerWorkbenchServices(reg);
            reg.define(IListService, ListService);
            reg.defineInstance(
                IPeekViewService,
                new (class extends mock<IPeekViewService>() {
                    declare readonly _serviceBrand: undefined;
                    override addExclusiveWidget(_editor: ICodeEditor, _widget: peekView.PeekViewWidget) {}
                })()
            );
            reg.defineInstance(
                ITextModelService,
                new (class extends mock<ITextModelService>() {
                    declare readonly _serviceBrand: undefined;
                    override createModelReference(resource: URI): Promise<IReference<IResolvedTextEditorModel>> {
                        return asPromise(() => {
                            // Return a mock reference if we have a text model for this URI
                            const model = fixtureTextModel.value;
                            if (model && resource.toString() === uri.toString()) {
                                const onWillDispose = new Emitter<void>();
                                const textEditorModel: IResolvedTextEditorModel = {
                                    textEditorModel: model,
                                    onWillDispose: onWillDispose.event,
                                    isReadonly: () => false,
                                    isResolved: () => true,
                                    isDisposed: () => false,
                                    getLanguageId: () => model.getLanguageId(),
                                    createSnapshot: () => model.createSnapshot(),
                                    resolve: async () => {},
                                    dispose: () => onWillDispose.dispose()
                                };
                                return { object: textEditorModel, dispose: () => {} };
                            }
                            throw new Error(`No model for ${resource.toString()}`);
                        });
                    }
                    override canHandleResource() {
                        return false;
                    }
                    override registerTextModelContentProvider() {
                        return { dispose: () => {} };
                    }
                })()
            );
        }
    });

    const textModel = disposableStore.add(createTextModel(instantiationService, SAMPLE_CODE, uri, 'typescript'));
    fixtureTextModel.value = textModel;

    const editorWidgetOptions: ICodeEditorWidgetOptions = { contributions: [] };

    const editor = instantiationService.createInstance(
        CodeEditorWidget,
        container,
        {
            automaticLayout: true,
            minimap: { enabled: false },
            lineNumbers: 'on',
            scrollBeyondLastLine: false,
            fontSize: 14,
            cursorBlinking: 'solid'
        },
        editorWidgetOptions
    );

    editor.setModel(textModel);
    focus(editor);

    const layoutData: LayoutData = { ratio: 0.7, heightInLines: 10 };

    const referenceWidget = instantiationService.createInstance(ReferenceWidget, editor, true, layoutData);
    // Register widget BEFORE editor so widget.dispose() runs first; otherwise
    // `ReferenceWidget.dispose()` calls `observableCodeEditor(disposed editor)`
    // which creates a fresh untracked ObservableCodeEditor.
    disposableStore.add(referenceWidget);
    disposableStore.add(editor);

    const range = { startLineNumber: 3, startColumn: 10, endLineNumber: 3, endColumn: 21 };
    referenceWidget.setTitle('processFile');
    referenceWidget.setMetaTitle('3 references');
    referenceWidget.show(range);

    const links = [
        { uri, range: { startLineNumber: 3, startColumn: 10, endLineNumber: 3, endColumn: 21 } },
        { uri, range: { startLineNumber: 16, startColumn: 26, endLineNumber: 16, endColumn: 37 } },
        { uri, range: { startLineNumber: 20, startColumn: 1, endLineNumber: 20, endColumn: 5 } }
    ];

    const model = new ReferencesModel(links, 'processFile');
    disposableStore.add(model);
    Promise.resolve(referenceWidget.setModel(model)).catch(onUnexpectedError);
}

export default defineThemedFixtureGroup({ PeekReferences: defineComponentFixture({ render: renderPeekReference }) });
