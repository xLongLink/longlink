/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { encodeBase64 } from '@/base/common/buffer.js';
import { canceled, onUnexpectedError } from '@/base/common/errors.js';
import { Disposable, DisposableMap, DisposableStore, toDisposable } from '@/base/common/lifecycle.js';
import { FileAccess } from '@/base/common/network.js';
import { URI } from '@/base/common/uri.js';
import { Proxied } from '@/base/common/worker/webWorker.js';
import { IEditorWorkerService } from '@/editor/common/services/editorWorker.js';
import { IWebWorkerService } from '@/platform/webWorker/browser/webWorkerService.js';

import { SnapshotContext } from '@/workbench/services/workingCopy/common/fileWorkingCopy.js';
import { NotebookCellTextModel } from '@/workbench/contrib/notebook/common/model/notebookCellTextModel.js';
import type { NotebookTextModel } from '@/workbench/contrib/notebook/common/model/notebookTextModel.js';
import {
    IMainCellDto,
    INotebookDiffResult,
    NotebookCellsChangeType,
    NotebookRawContentEventDto
} from '@/workbench/contrib/notebook/common/notebookCommon.js';
import { INotebookService } from '@/workbench/contrib/notebook/common/notebookService.js';
import { NotebookWorker } from '@/workbench/contrib/notebook/common/services/notebookWebWorker.js';
import { INotebookEditorWorkerService } from '@/workbench/contrib/notebook/common/services/notebookWorkerService.js';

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

    private client?: NotebookWorkerClient;

    constructor(
        @INotebookService private readonly notebookService: INotebookService,
        @IEditorWorkerService private readonly editorWorker: IEditorWorkerService,
        @IWebWorkerService private readonly webWorkerService: IWebWorkerService
    ) {
        super();
    }

    private get worker(): NotebookWorkerClient {
        return this.client ??= this._register(new NotebookWorkerClient(this.notebookService, this.webWorkerService));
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
        return this.worker.sync([original, modified]).$computeDiff(original.toString(), modified.toString());
    }

    async canPromptRecommendation(model: URI): Promise<boolean> {
        return this.worker.sync([model]).$canPromptRecommendation(model.toString());
    }
}

class NotebookWorkerClient extends Disposable {
    private readonly _syncedModels = this._register(new DisposableMap<string>());
    private readonly _proxy: Proxied<NotebookWorker>;

    constructor(
        private readonly _notebookService: INotebookService,
        webWorkerService: IWebWorkerService
    ) {
        super();
        const worker = this._register(
            webWorkerService.createWorkerClient<NotebookWorker>({
                esmModuleLocation: FileAccess.asBrowserUri(
                    'workbench/contrib/notebook/common/services/notebookWebWorkerMain.js'
                ),
                label: 'NotebookEditorWorker'
            })
        );
        this._proxy = worker.proxy;
    }

    sync(resources: URI[]): Proxied<NotebookWorker> {
        for (const resource of resources) {
            const modelUrl = resource.toString();
            if (this._syncedModels.has(modelUrl)) continue;
            const model = this._notebookService.getNotebookTextModel(resource);
            if (model) this._beginModelSync(modelUrl, model);
        }
        return this._proxy;
    }

    private _beginModelSync(modelUrl: string, model: NotebookTextModel): void {
        this._proxy
            .$acceptNewModel(
                modelUrl,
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

        const addCellContentChangeHandler = (cell: NotebookCellTextModel) => {
            toDispose.add(
                cell.onDidChangeContent((e) => {
                    if (typeof e === 'object' && e.type === 'model') {
                        this._proxy.$acceptCellModelChanged(modelUrl, cell.handle, e.event)?.catch(onUnexpectedError);
                    }
                })
            );
        };

        model.cells.forEach(addCellContentChangeHandler);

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
                    .$acceptModelChanged(modelUrl, { rawEvents: dto, versionId: event.versionId })
                    ?.catch(onUnexpectedError);
            })
        );

        toDispose.add(
            model.onWillDispose(() => {
                this._syncedModels.deleteAndDispose(modelUrl);
            })
        );
        toDispose.add(
            toDisposable(() => {
                this._proxy.$acceptRemovedModel(modelUrl)?.catch(onUnexpectedError);
            })
        );

        this._syncedModels.set(modelUrl, toDispose);
    }
}
