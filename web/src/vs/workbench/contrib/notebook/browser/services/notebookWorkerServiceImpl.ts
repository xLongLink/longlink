/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { encodeBase64 } from '@vswork/core/common/buffer.js';
import { canceled, onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable, DisposableStore, dispose, IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { FileAccess, Schemas } from '@vswork/core/common/network.js';
import { isEqual } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { IWebWorkerClient, Proxied } from '@vswork/core/common/worker/webWorker.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { TextModel } from '@vswork/editor/common/model/textModel.js';
import { IEditorWorkerService } from '@vswork/editor/common/services/editorWorker.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { WebWorkerDescriptor } from '@vswork/platform/webWorker/browser/webWorkerDescriptor.js';
import { IWebWorkerService } from '@vswork/platform/webWorker/browser/webWorkerService.js';

import { SnapshotContext } from '@/vs/workbench/services/workingCopy/common/fileWorkingCopy.js';
import { NotebookCellTextModel } from '@/vs/workbench/contrib/notebook/common/model/notebookCellTextModel.js';
import type { NotebookTextModel } from '@/vs/workbench/contrib/notebook/common/model/notebookTextModel.js';
import {
    CellUri,
    createNotebookDictionary,
    IMainCellDto,
    INotebookDiffResult,
    NotebookCellsChangeType,
    NotebookRawContentEventDto
} from '@/vs/workbench/contrib/notebook/common/notebookCommon.js';
import { INotebookService } from '@/vs/workbench/contrib/notebook/common/notebookService.js';
import { NotebookWorker } from '@/vs/workbench/contrib/notebook/common/services/notebookWebWorker.js';
import { INotebookEditorWorkerService } from '@/vs/workbench/contrib/notebook/common/services/notebookWorkerService.js';

function snapshot(model: NotebookTextModel) {
    const data = model.createSnapshot({ context: SnapshotContext.Save, outputSizeLimit: 0 });
    return {
        version: model.versionId,
        metadata: JSON.stringify(data.metadata),
        cells: data.cells.map(cell => JSON.stringify([
            cell.cellKind, cell.language, cell.mime, cell.source, cell.metadata, cell.internalMetadata?.internalId,
            cell.outputs.map(output => [output.metadata, output.outputs.map(item => [item.mime, encodeBase64(item.data)])])
        ]))
    };
}

export class NotebookEditorWorkerServiceImpl extends Disposable implements INotebookEditorWorkerService {
    declare readonly _serviceBrand: undefined;

    private readonly _workerManager: WorkerManager;

    constructor(
        @INotebookService private readonly notebookService: INotebookService,
        @IEditorWorkerService private readonly editorWorker: IEditorWorkerService,
        @IModelService modelService: IModelService,
        @IWebWorkerService webWorkerService: IWebWorkerService
    ) {
        super();

        this._workerManager = this._register(new WorkerManager(notebookService, modelService, webWorkerService));
    }
    canComputeDiff(original: URI, modified: URI): boolean {
        return !!this.notebookService.getNotebookTextModel(original) && !!this.notebookService.getNotebookTextModel(modified);
    }

    async computeDiff(original: URI, modified: URI): Promise<INotebookDiffResult> {
        const workspace = (uri: URI) => uri.scheme === 'vswork' || uri.scheme === 'vswork-git';
        if (workspace(original) && workspace(modified)) {
            const left = this.notebookService.getNotebookTextModel(original);
            const right = this.notebookService.getNotebookTextModel(modified);
            if (!left || !right || !this.editorWorker.workspaceDiff) throw canceled();
            const a = snapshot(left);
            const b = snapshot(right);
            const result = await this.editorWorker.workspaceDiff({ notebook: true, original: a.cells, modified: b.cells });
            if (!result || left.versionId !== a.version || right.versionId !== b.version ||
                left !== this.notebookService.getNotebookTextModel(original) ||
                right !== this.notebookService.getNotebookTextModel(modified)) throw canceled();
            return {
                metadataChanged: a.metadata !== b.metadata,
                cellsDiff: {
                    quitEarly: result.quitEarly,
                    changes: result.changes.map(([x, y, u, v]) => {
                        if (x > y || u > v || y > a.cells.length || v > b.cells.length) throw new Error('Invalid cell range.');
                        return { originalStart: x, originalLength: y - x, modifiedStart: u, modifiedLength: v - u };
                    })
                }
            };
        }
        return this._workerManager.withWorker().then((client) => {
            return client.computeDiff(original, modified);
        });
    }

    canPromptRecommendation(model: URI): Promise<boolean> {
        return this._workerManager.withWorker().then((client) => {
            return client.canPromptRecommendation(model);
        });
    }
}

class WorkerManager extends Disposable {
    private _editorWorkerClient: NotebookWorkerClient | null;
    // private _lastWorkerUsedTime: number;

    constructor(
        private readonly _notebookService: INotebookService,
        private readonly _modelService: IModelService,
        private readonly _webWorkerService: IWebWorkerService
    ) {
        super();
        this._editorWorkerClient = null;
        // this._lastWorkerUsedTime = (new Date()).getTime();
    }

    withWorker(): Promise<NotebookWorkerClient> {
        // this._lastWorkerUsedTime = (new Date()).getTime();
        if (!this._editorWorkerClient) {
            this._editorWorkerClient = new NotebookWorkerClient(
                this._notebookService,
                this._modelService,
                this._webWorkerService
            );
            this._register(this._editorWorkerClient);
        }
        return Promise.resolve(this._editorWorkerClient);
    }
}

class NotebookEditorModelManager extends Disposable {
    private _syncedModels: { [modelUrl: string]: IDisposable } = createNotebookDictionary();
    private _syncedModelsLastUsedTime: { [modelUrl: string]: number } = createNotebookDictionary();

    constructor(
        private readonly _proxy: Proxied<NotebookWorker>,
        private readonly _notebookService: INotebookService,
        private readonly _modelService: IModelService
    ) {
        super();
    }

    public ensureSyncedResources(resources: URI[]): void {
        for (const resource of resources) {
            const resourceStr = resource.toString();

            if (!this._syncedModels[resourceStr]) {
                this._beginModelSync(resource);
            }
            if (this._syncedModels[resourceStr]) {
                this._syncedModelsLastUsedTime[resourceStr] = new Date().getTime();
            }
        }
    }

    private _beginModelSync(resource: URI): void {
        const model = this._notebookService
            .listNotebookDocuments()
            .find((document) => document.uri.toString() === resource.toString());
        if (!model) {
            return;
        }

        const modelUrl = resource.toString();

        this._proxy
            .$acceptNewModel(
                model.uri.toString(),
                model.metadata,
                model.transientOptions.transientDocumentMetadata,
                model.cells.map((cell) => ({
                    handle: cell.handle,
                    url: cell.uri.toString(),
                    source: cell.textBuffer.getLinesContent(),
                    eol: cell.textBuffer.getEOL(),
                    versionId: cell.textModel?.getVersionId() ?? 0,
                    language: cell.language,
                    mime: cell.mime,
                    cellKind: cell.cellKind,
                    outputs: cell.outputs.map((op) => ({ outputId: op.outputId, outputs: op.outputs })),
                    metadata: cell.metadata,
                    internalMetadata: cell.internalMetadata
                }))
            )
            ?.catch(onUnexpectedError);

        const toDispose = new DisposableStore();

        const cellToDto = (cell: NotebookCellTextModel): IMainCellDto => {
            return {
                handle: cell.handle,
                url: cell.uri.toString(),
                source: cell.textBuffer.getLinesContent(),
                eol: cell.textBuffer.getEOL(),
                versionId: 0,
                language: cell.language,
                cellKind: cell.cellKind,
                outputs: cell.outputs.map((op) => ({ outputId: op.outputId, outputs: op.outputs })),
                metadata: cell.metadata,
                internalMetadata: cell.internalMetadata
            };
        };

        const cellHandlers = new Set<NotebookCellTextModel>();
        const addCellContentChangeHandler = (cell: NotebookCellTextModel) => {
            cellHandlers.add(cell);
            toDispose.add(
                cell.onDidChangeContent((e) => {
                    if (typeof e === 'object' && e.type === 'model') {
                        this._proxy.$acceptCellModelChanged(modelUrl, cell.handle, e.event)?.catch(onUnexpectedError);
                    }
                })
            );
        };

        model.cells.forEach((cell) => addCellContentChangeHandler(cell));
        // Possible some of the models have not yet been loaded.
        // If all have been loaded, for all cells, then no need to listen to model add events.
        if (model.cells.length !== cellHandlers.size) {
            toDispose.add(
                this._modelService.onModelAdded((textModel: ITextModel) => {
                    if (textModel.uri.scheme !== Schemas.vscodeNotebookCell || !(textModel instanceof TextModel)) {
                        return;
                    }
                    const cellUri = CellUri.parse(textModel.uri);
                    if (!cellUri || !isEqual(cellUri.notebook, model.uri)) {
                        return;
                    }
                    const cell = model.cells.find((cell) => cell.handle === cellUri.handle);
                    if (cell) {
                        addCellContentChangeHandler(cell);
                    }
                })
            );
        }

        toDispose.add(
            model.onDidChangeContent((event) => {
                const dto: NotebookRawContentEventDto[] = [];
                event.rawEvents.forEach((e) => {
                    switch (e.kind) {
                        case NotebookCellsChangeType.ModelChange:
                        case NotebookCellsChangeType.Initialize: {
                            dto.push({
                                kind: e.kind,
                                changes: e.changes.map(
                                    (diff) =>
                                        [
                                            diff[0],
                                            diff[1],
                                            diff[2].map((cell) => cellToDto(cell as NotebookCellTextModel))
                                        ] as [number, number, IMainCellDto[]]
                                )
                            });

                            for (const change of e.changes) {
                                for (const cell of change[2]) {
                                    addCellContentChangeHandler(cell as NotebookCellTextModel);
                                }
                            }
                            break;
                        }
                        case NotebookCellsChangeType.Move: {
                            dto.push({
                                kind: NotebookCellsChangeType.Move,
                                index: e.index,
                                length: e.length,
                                newIdx: e.newIdx,
                                cells: e.cells.map((cell) => cellToDto(cell as NotebookCellTextModel))
                            });
                            break;
                        }
                        case NotebookCellsChangeType.ChangeCellContent:
                            // Changes to cell content are handled by the cell model change listener.
                            break;
                        case NotebookCellsChangeType.ChangeDocumentMetadata:
                            dto.push({ kind: e.kind, metadata: e.metadata });
                            break;
                        default:
                            dto.push(e);
                    }
                });

                this._proxy
                    .$acceptModelChanged(modelUrl.toString(), { rawEvents: dto, versionId: event.versionId })
                    ?.catch(onUnexpectedError);
            })
        );

        toDispose.add(
            model.onWillDispose(() => {
                this._stopModelSync(modelUrl);
            })
        );
        toDispose.add(
            toDisposable(() => {
                this._proxy.$acceptRemovedModel(modelUrl)?.catch(onUnexpectedError);
            })
        );

        this._syncedModels[modelUrl] = toDispose;
    }

    private _stopModelSync(modelUrl: string): void {
        const toDispose = this._syncedModels[modelUrl];
        delete this._syncedModels[modelUrl];
        delete this._syncedModelsLastUsedTime[modelUrl];
        dispose(toDispose);
    }
}

class NotebookWorkerClient extends Disposable {
    private _worker: IWebWorkerClient<NotebookWorker> | null;
    private _modelManager: NotebookEditorModelManager | null;

    constructor(
        private readonly _notebookService: INotebookService,
        private readonly _modelService: IModelService,
        private readonly _webWorkerService: IWebWorkerService
    ) {
        super();
        this._worker = null;
        this._modelManager = null;
    }

    computeDiff(original: URI, modified: URI) {
        const proxy = this._ensureSyncedResources([original, modified]);
        return proxy.$computeDiff(original.toString(), modified.toString());
    }

    canPromptRecommendation(modelUri: URI) {
        const proxy = this._ensureSyncedResources([modelUri]);
        return proxy.$canPromptRecommendation(modelUri.toString());
    }

    private _getOrCreateModelManager(proxy: Proxied<NotebookWorker>): NotebookEditorModelManager {
        if (!this._modelManager) {
            this._modelManager = this._register(
                new NotebookEditorModelManager(proxy, this._notebookService, this._modelService)
            );
        }
        return this._modelManager;
    }

    protected _ensureSyncedResources(resources: URI[]): Proxied<NotebookWorker> {
        const proxy = this._getOrCreateWorker().proxy;
        this._getOrCreateModelManager(proxy).ensureSyncedResources(resources);
        return proxy;
    }

    private _getOrCreateWorker(): IWebWorkerClient<NotebookWorker> {
        if (!this._worker) {
            this._worker = this._register(
                this._webWorkerService.createWorkerClient<NotebookWorker>(
                    new WebWorkerDescriptor({
                        esmModuleLocation: FileAccess.asBrowserUri(
                            'vs/workbench/contrib/notebook/common/services/notebookWebWorkerMain.js'
                        ),
                        label: 'NotebookEditorWorker'
                    })
                )
            );
        }
        return this._worker;
    }
}
