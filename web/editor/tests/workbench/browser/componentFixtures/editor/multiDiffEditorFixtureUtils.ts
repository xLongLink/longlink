/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Event } from '@vswork/core/common/event.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { constObservable } from '@vswork/core/common/observable.js';
import { extUri } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { IDiffProviderFactoryService } from '@vswork/editor/browser/widget/diffEditor/diffProviderFactoryService.js';
import { RefCounted } from '@vswork/editor/browser/widget/diffEditor/utils.js';
import { DiffItemSource, IDocumentDiffItem } from '@vswork/editor/browser/widget/multiDiffEditor/model.js';
import { MultiDiffEditorWidget } from '@vswork/editor/browser/widget/multiDiffEditor/multiDiffEditorWidget.js';
import {
    IResourceLabel as IMultiDiffResourceLabel,
    IWorkbenchUIElementFactory
} from '@vswork/editor/browser/widget/multiDiffEditor/workbenchUIElementFactory.js';
import { IDiffEditorOptions } from '@vswork/editor/common/config/editorOptions.js';
import { IDocumentDiff, IDocumentDiffProviderOptions } from '@vswork/editor/common/diff/documentDiffProvider.js';
import type { MultiDiffEditorVariant } from '@vswork/editor/common/multiDiffEditor.js';
import { IEditorWorkerService } from '@vswork/editor/common/services/editorWorker.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ITextResourceConfigurationService } from '@vswork/editor/common/services/textResourceConfiguration.js';
import { TestEditorWorkerService } from '@vswork/editor/tests/common/services/testEditorWorkerService.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IListService, ListService } from '@vswork/platform/list/browser/listService.js';
import { IEditorProgressService } from '@vswork/platform/progress/common/progress.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { testIWorkspace } from '@vswork/platform/tests/workspace/common/testWorkspace.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { IWorkspace, IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { ResourceLabel } from '../../../../../../src/vs/workbench/browser/labels.js';
import { ISCMViewService } from '../../../../../../src/vs/workbench/contrib/scm/common/scm.js';
import { IDecorationsService } from '../../../../../../src/vs/workbench/services/decorations/common/decorations.js';
import { INotebookDocumentService } from '../../../../../../src/vs/workbench/services/notebook/common/notebookDocumentService.js';
import { ITextFileService } from '../../../../../../src/vs/workbench/services/textfile/common/textfiles.js';
import {
    ComponentFixtureContext,
    createEditorServices,
    createTextModel,
    registerWorkbenchServices
} from '../fixtureUtils.js';

export class FixtureWorkbenchUIElementFactory implements IWorkbenchUIElementFactory {
    constructor(
        @IInstantiationService
        private readonly _instantiationService: IInstantiationService
    ) {}

    createResourceLabel(element: HTMLElement): IMultiDiffResourceLabel {
        const label = this._instantiationService.createInstance(ResourceLabel, element, {});
        return {
            setUri(uri, options = {}) {
                if (!uri) {
                    label.element.clear();
                } else {
                    label.element.setFile(uri, { strikethrough: options.strikethrough });
                }
            },
            dispose() {
                label.dispose();
            }
        };
    }
}

const originalCode1 = `function greet(name: string): string {
	return 'Hello, ' + name;
}

function main() {
	console.log(greet('World'));
}`;

const modifiedCode1 = `function greet(name: string, greeting = 'Hello'): string {
	return \`\${greeting}, \${name}!\`;
}

function farewell(name: string): string {
	return \`Goodbye, \${name}!\`;
}

function main() {
	console.log(greet('World'));
	console.log(farewell('World'));
}`;

const originalCode2 = `export interface Config {
	host: string;
	port: number;
}

export const defaultConfig: Config = {
	host: 'localhost',
	port: 3000,
};`;

const modifiedCode2 = `export interface Config {
	host: string;
	port: number;
	secure: boolean;
	timeout: number;
}

export const defaultConfig: Config = {
	host: 'localhost',
	port: 8080,
	secure: true,
	timeout: 30000,
};`;

const originalCode3 = `import { Config } from './config';

export function createServer(config: Config) {
	return { config };
}`;

const modifiedCode3 = `import { Config } from './config';

export function createServer(config: Config) {
	const { host, port, secure } = config;
	const protocol = secure ? 'https' : 'http';
	console.log(\`Starting server at \${protocol}://\${host}:\${port}\`);
	return { config, url: \`\${protocol}://\${host}:\${port}\` };
}`;

export function createMultiDiffEditorFixtureServices(
    disposableStore: DisposableStore,
    theme: ComponentFixtureContext['theme'],
    diffProviderFactory: IDiffProviderFactoryService,
    showStructuralDiff = false
) {
    return createEditorServices(disposableStore, {
        colorTheme: theme,
        additionalServices: (reg) => {
            reg.defineInstance(IDiffProviderFactoryService, diffProviderFactory);
            reg.definePartialInstance(IEditorProgressService, {
                show: () => ({ total: () => {}, worked: () => {}, done: () => {} })
            });
            reg.defineInstance(
                IDecorationsService,
                new (class extends mock<IDecorationsService>() {
                    override onDidChangeDecorations = Event.None;
                })()
            );
            reg.defineInstance(
                ITextFileService,
                new (class extends mock<ITextFileService>() {
                    override readonly untitled = new (class extends mock<ITextFileService['untitled']>() {
                        override readonly onDidChangeLabel = Event.None;
                    })();
                })()
            );
            reg.defineInstance(
                IWorkspaceContextService,
                new (class extends mock<IWorkspaceContextService>() {
                    override onDidChangeWorkspaceFolders = Event.None;
                    override getWorkspace(): IWorkspace {
                        return testIWorkspace({ id: '', folders: [], configuration: undefined });
                    }
                })()
            );
            reg.definePartialInstance(INotebookDocumentService, { getNotebook: () => undefined });
            reg.define(IListService, ListService);
            // The file list shows the structural changes of files while the Source Control view does.
            reg.definePartialInstance(ISCMViewService, { showStructuralDiff: constObservable(showStructuralDiff) });
            reg.define(IEditorWorkerService, FixtureEditorWorkerService);
            reg.definePartialInstance(ITextResourceConfigurationService, { getValue: <T>() => undefined as T });
            reg.definePartialInstance(IUriIdentityService, { extUri });
            registerWorkbenchServices(reg);
        }
    });
}

/** Computes text diffs, which structural changes are computed from, the same way as the diffs that the fixtures show. */
class FixtureEditorWorkerService extends TestEditorWorkerService {
    constructor(
        @IDiffProviderFactoryService
        private readonly _diffProviderFactoryService: IDiffProviderFactoryService,
        @IModelService private readonly _modelService: IModelService
    ) {
        super();
    }

    override async computeDiff(
        original: URI,
        modified: URI,
        options: IDocumentDiffProviderOptions
    ): Promise<IDocumentDiff | null> {
        const originalModel = this._modelService.getModel(original);
        const modifiedModel = this._modelService.getModel(modified);
        return originalModel && modifiedModel
            ? this._diffProviderFactoryService
                  .createDiffProvider({})
                  .computeDiff(originalModel, modifiedModel, options, CancellationToken.None)
            : null;
    }
}

export function createMultiDiffEditorFixtureWidget(
    instantiationService: IInstantiationService,
    container: HTMLElement,
    diffEditorOptions?: IDiffEditorOptions,
    variant: MultiDiffEditorVariant = 'noCards'
) {
    const uiFactory = instantiationService.createInstance(FixtureWorkbenchUIElementFactory);
    return instantiationService.createInstance(MultiDiffEditorWidget, container, uiFactory, {
        variant,
        diffEditorOptions
    });
}

export interface IMultiDiffEditorFixtureDocumentSide {
    readonly uri: string;
    readonly text?: string;
}

export function createMultiDiffEditorFixtureDocument(
    instantiationService: TestInstantiationService,
    textModels: DisposableStore,
    sides: {
        readonly original?: IMultiDiffEditorFixtureDocumentSide;
        readonly modified?: IMultiDiffEditorFixtureDocumentSide;
        readonly languageId?: string;
    }
): RefCounted<IDocumentDiffItem> {
    const createSource = (side: IMultiDiffEditorFixtureDocumentSide | undefined): DiffItemSource | undefined => {
        if (!side) {
            return undefined;
        }
        const uri = URI.parse(side.uri);
        const model =
            side.text === undefined
                ? undefined
                : textModels.add(
                      createTextModel(instantiationService, side.text, uri, sides.languageId ?? 'typescript')
                  );
        return new DiffItemSource(uri, model);
    };
    return RefCounted.createOfNonDisposable<IDocumentDiffItem>(
        { original: createSource(sides.original), modified: createSource(sides.modified) },
        { dispose() {} }
    );
}

export function createMultiDiffEditorFixtureDocuments(
    instantiationService: TestInstantiationService,
    textModels: DisposableStore
) {
    const original1 = textModels.add(
        createTextModel(instantiationService, originalCode1, URI.parse('inmemory://original/greet.ts'), 'typescript')
    );
    const modified1 = textModels.add(
        createTextModel(instantiationService, modifiedCode1, URI.parse('inmemory://modified/greet.ts'), 'typescript')
    );
    const original2 = textModels.add(
        createTextModel(instantiationService, originalCode2, URI.parse('inmemory://original/config.ts'), 'typescript')
    );
    const modified2 = textModels.add(
        createTextModel(instantiationService, modifiedCode2, URI.parse('inmemory://modified/config.ts'), 'typescript')
    );
    const original3 = textModels.add(
        createTextModel(instantiationService, originalCode3, URI.parse('inmemory://original/server.ts'), 'typescript')
    );
    const modified3 = textModels.add(
        createTextModel(instantiationService, modifiedCode3, URI.parse('inmemory://modified/server.ts'), 'typescript')
    );
    return {
        doc1: RefCounted.createOfNonDisposable<IDocumentDiffItem>(
            {
                original: new DiffItemSource(original1.uri, original1),
                modified: new DiffItemSource(modified1.uri, modified1)
            },
            { dispose() {} }
        ),
        doc2: RefCounted.createOfNonDisposable<IDocumentDiffItem>(
            {
                original: new DiffItemSource(original2.uri, original2),
                modified: new DiffItemSource(modified2.uri, modified2)
            },
            { dispose() {} }
        ),
        doc3: RefCounted.createOfNonDisposable<IDocumentDiffItem>(
            {
                original: new DiffItemSource(original3.uri, original3),
                modified: new DiffItemSource(modified3.uri, modified3)
            },
            { dispose() {} }
        )
    };
}
