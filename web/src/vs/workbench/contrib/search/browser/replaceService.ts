/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Promises } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable, IReference } from '@vswork/core/common/lifecycle.js';
import * as network from '@vswork/core/common/network.js';
import { dirname } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import * as nls from '@vswork/core/nls.js';
import { IBulkEditService, ResourceTextEdit } from '@vswork/editor/browser/services/bulkEditService.js';
import { EditOperation, ISingleEditOperation } from '@vswork/editor/common/core/editOperation.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { ScrollType } from '@vswork/editor/common/editorCommon.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { createTextBufferFactoryFromSnapshot } from '@vswork/editor/common/model/textModel.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ITextModelContentProvider, ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILabelService } from '@vswork/platform/label/common/label.js';
import { IProgress, IProgressStep } from '@vswork/platform/progress/common/progress.js';

import { IWorkbenchContribution } from '@/vs/workbench/common/contributions.js';
import { SaveSourceRegistry } from '@/vs/workbench/common/editor.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { ITextFileService } from '@/vs/workbench/services/textfile/common/textfiles.js';
import { CellUri, IResolvedNotebookEditorModel } from '@/vs/workbench/contrib/notebook/common/notebookCommon.js';
import { INotebookEditorModelResolverService } from '@/vs/workbench/contrib/notebook/common/notebookEditorModelResolverService.js';
import { isIMatchInNotebook } from '@/vs/workbench/contrib/search/browser/notebookSearch/notebookSearchModelBase.js';
import { IReplaceService } from '@/vs/workbench/contrib/search/browser/replace.js';
import {
    FileMatchOrMatch,
    ISearchTreeFileMatch,
    ISearchTreeMatch,
    isSearchTreeFileMatch,
    isSearchTreeMatch
} from '@/vs/workbench/contrib/search/browser/searchTreeModel/searchTreeCommon.js';
import { ISearchViewModelWorkbenchService } from '@/vs/workbench/contrib/search/browser/searchTreeModel/searchViewModelWorkbenchService.js';

const REPLACE_PREVIEW = 'replacePreview';

const toReplaceResource = (fileResource: URI): URI => {
    return fileResource.with({
        scheme: network.Schemas.internal,
        fragment: REPLACE_PREVIEW,
        query: JSON.stringify({ scheme: fileResource.scheme })
    });
};

const toFileResource = (replaceResource: URI): URI => {
    const query: unknown = JSON.parse(replaceResource.query);
    const scheme = query && typeof query === 'object' && 'scheme' in query ? query.scheme : undefined;
    return replaceResource.with({ scheme: typeof scheme === 'string' ? scheme : undefined, fragment: '', query: '' });
};

export class ReplacePreviewContentProvider implements ITextModelContentProvider, IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.replacePreviewContentProvider';

    constructor(
        @IInstantiationService
        private readonly instantiationService: IInstantiationService,
        @ITextModelService
        private readonly textModelResolverService: ITextModelService
    ) {
        this.textModelResolverService.registerTextModelContentProvider(network.Schemas.internal, this);
    }

    provideTextContent(uri: URI): Promise<ITextModel> | null {
        if (uri.fragment === REPLACE_PREVIEW) {
            return this.instantiationService.createInstance(ReplacePreviewModel).resolve(uri);
        }
        return null;
    }
}

class ReplacePreviewModel extends Disposable {
    constructor(
        @IModelService private readonly modelService: IModelService,
        @ILanguageService private readonly languageService: ILanguageService,
        @ITextModelService
        private readonly textModelResolverService: ITextModelService,
        @IReplaceService private readonly replaceService: IReplaceService,
        @ISearchViewModelWorkbenchService
        private readonly searchWorkbenchService: ISearchViewModelWorkbenchService
    ) {
        super();
    }

    async resolve(replacePreviewUri: URI): Promise<ITextModel> {
        const fileResource = toFileResource(replacePreviewUri);
        const fileMatch = this.searchWorkbenchService.searchModel.searchResult
            .matches(false)
            .filter((match) => match.resource.toString() === fileResource.toString())[0];
        const ref = this._register(await this.textModelResolverService.createModelReference(fileResource));
        const sourceModel = ref.object.textEditorModel;
        const sourceModelLanguageId = sourceModel.getLanguageId();
        const replacePreviewModel = this.modelService.createModel(
            createTextBufferFactoryFromSnapshot(sourceModel.createSnapshot()),
            this.languageService.createById(sourceModelLanguageId),
            replacePreviewUri
        );
        this._register(
            fileMatch.onChange(({ forceUpdateModel }) =>
                this.update(sourceModel, replacePreviewModel, fileMatch, forceUpdateModel)
            )
        );
        this._register(
            this.searchWorkbenchService.searchModel.onReplaceTermChanged(() =>
                this.update(sourceModel, replacePreviewModel, fileMatch)
            )
        );
        this._register(fileMatch.onDispose(() => replacePreviewModel.dispose())); // TODO@Sandeep we should not dispose a model directly but rather the reference (depends on https://github.com/microsoft/vscode/issues/17073)
        this._register(replacePreviewModel.onWillDispose(() => this.dispose()));
        this._register(sourceModel.onWillDispose(() => this.dispose()));
        return replacePreviewModel;
    }

    private update(
        sourceModel: ITextModel,
        replacePreviewModel: ITextModel,
        fileMatch: ISearchTreeFileMatch,
        override: boolean = false
    ): void {
        if (!sourceModel.isDisposed() && !replacePreviewModel.isDisposed()) {
            this.replaceService.updateReplacePreview(fileMatch, override)?.catch(onUnexpectedError);
        }
    }
}

export class ReplaceService implements IReplaceService {
    declare readonly _serviceBrand: undefined;

    private static readonly REPLACE_SAVE_SOURCE = SaveSourceRegistry.registerSource(
        'searchReplace.source',
        nls.localize('searchReplace.source', 'Search and Replace')
    );

    constructor(
        @ITextFileService private readonly textFileService: ITextFileService,
        @IEditorService private readonly editorService: IEditorService,
        @ITextModelService
        private readonly textModelResolverService: ITextModelService,
        @IBulkEditService private readonly bulkEditorService: IBulkEditService,
        @ILabelService private readonly labelService: ILabelService,
        @INotebookEditorModelResolverService
        private readonly notebookEditorModelResolverService: INotebookEditorModelResolverService
    ) {}

    replace(match: ISearchTreeMatch): Promise<(boolean | undefined)[]>;
    replace(files: ISearchTreeFileMatch[], progress?: IProgress<IProgressStep>): Promise<(boolean | undefined)[]>;
    replace(
        match: FileMatchOrMatch,
        progress?: IProgress<IProgressStep>,
        resource?: URI
    ): Promise<(boolean | undefined)[]>;
    async replace(
        arg: FileMatchOrMatch | ISearchTreeFileMatch[],
        progress: IProgress<IProgressStep> | undefined = undefined,
        resource: URI | null = null
    ): Promise<(boolean | undefined)[]> {
        const edits = this.createEdits(arg, resource);
        await this.bulkEditorService.apply(edits, { progress });

        const rawTextPromises = edits.map(async (e) => {
            if (e.resource.scheme === network.Schemas.vscodeNotebookCell) {
                const notebookResource = CellUri.parse(e.resource)?.notebook;
                if (notebookResource) {
                    let ref: IReference<IResolvedNotebookEditorModel> | undefined;
                    try {
                        ref = await this.notebookEditorModelResolverService.resolve(notebookResource);
                        await ref.object.save({ source: ReplaceService.REPLACE_SAVE_SOURCE });
                    } finally {
                        ref?.dispose();
                    }
                }
                return undefined;
            } else {
                return this.textFileService.files.get(e.resource)?.save({ source: ReplaceService.REPLACE_SAVE_SOURCE });
            }
        });

        return Promises.settled(rawTextPromises);
    }

    async openReplacePreview(
        element: FileMatchOrMatch,
        preserveFocus?: boolean,
        sideBySide?: boolean,
        pinned?: boolean
    ): Promise<void> {
        const fileMatch = isSearchTreeMatch(element) ? element.parent() : element;

        const editor = await this.editorService.openEditor({
            original: { resource: fileMatch.resource },
            modified: { resource: toReplaceResource(fileMatch.resource) },
            label: nls.localize(
                'fileReplaceChanges',
                '{0} ↔ {1} (Replace Preview)',
                fileMatch.name(),
                fileMatch.name()
            ),
            description: this.labelService.getUriLabel(dirname(fileMatch.resource), { relative: true }),
            options: { preserveFocus, pinned, revealIfVisible: true }
        });
        const input = editor?.input;
        const disposable = fileMatch.onDispose(() => {
            input?.dispose();
            disposable.dispose();
        });
        await this.updateReplacePreview(fileMatch);
        if (editor) {
            const editorControl = editor.getControl();
            if (isSearchTreeMatch(element) && editorControl) {
                editorControl.revealLineInCenter(element.range().startLineNumber, ScrollType.Immediate);
            }
        }
    }

    async updateReplacePreview(fileMatch: ISearchTreeFileMatch, override: boolean = false): Promise<void> {
        const replacePreviewUri = toReplaceResource(fileMatch.resource);
        const [sourceModelRef, replaceModelRef] = await Promise.all([
            this.textModelResolverService.createModelReference(fileMatch.resource),
            this.textModelResolverService.createModelReference(replacePreviewUri)
        ]);
        const sourceModel = sourceModelRef.object.textEditorModel;
        const replaceModel = replaceModelRef.object.textEditorModel;
        // If model is disposed do not update
        try {
            if (sourceModel && replaceModel) {
                if (override) {
                    replaceModel.setValue(sourceModel.getValue());
                } else {
                    Promise.resolve(replaceModel.undo()).catch(onUnexpectedError);
                }
                this.applyEditsToPreview(fileMatch, replaceModel);
            }
        } finally {
            sourceModelRef.dispose();
            replaceModelRef.dispose();
        }
    }

    private applyEditsToPreview(fileMatch: ISearchTreeFileMatch, replaceModel: ITextModel): void {
        const resourceEdits = this.createEdits(fileMatch, replaceModel.uri);
        const modelEdits: ISingleEditOperation[] = [];
        for (const resourceEdit of resourceEdits) {
            modelEdits.push(
                EditOperation.replaceMove(Range.lift(resourceEdit.textEdit.range), resourceEdit.textEdit.text)
            );
        }
        replaceModel.pushEditOperations(
            [],
            modelEdits.sort((a, b) => Range.compareRangesUsingStarts(a.range, b.range)),
            () => []
        );
    }

    private createEdits(
        arg: FileMatchOrMatch | ISearchTreeFileMatch[],
        resource: URI | null = null
    ): ResourceTextEdit[] {
        const edits: ResourceTextEdit[] = [];

        if (isSearchTreeMatch(arg)) {
            if (!arg.isReadonly) {
                if (isIMatchInNotebook(arg)) {
                    // only apply edits if it's not a webview match, since webview matches are read-only
                    const match = arg;
                    edits.push(this.createEdit(match, match.replaceString, match.cell?.uri));
                } else {
                    const match = arg;
                    edits.push(this.createEdit(match, match.replaceString, resource));
                }
            }
        }

        if (isSearchTreeFileMatch(arg)) {
            arg = [arg];
        }

        if (arg instanceof Array) {
            arg.forEach((element) => {
                const fileMatch = element;
                if (fileMatch.count() > 0) {
                    edits.push(...fileMatch.matches().flatMap((match) => this.createEdits(match, resource)));
                }
            });
        }
        return edits;
    }

    private createEdit(match: ISearchTreeMatch, text: string, resource: URI | null = null): ResourceTextEdit {
        const fileMatch: ISearchTreeFileMatch = match.parent();
        return new ResourceTextEdit(
            resource ?? fileMatch.resource,
            { range: match.range(), text },
            undefined,
            undefined
        );
    }
}
