/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { memoize } from '@vswork/core/common/decorators.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { revive } from '@vswork/core/common/marshalling.js';
import { FileAccess, Schemas } from '@vswork/core/common/network.js';
import { basename, joinPath } from '@vswork/core/common/resources.js';
import { URI, UriComponents } from '@vswork/core/common/uri.js';
import { IWebWorkerClient, logOnceWebWorkerWarning } from '@vswork/core/common/worker/webWorker.js';
import { localize } from '@vswork/core/nls.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { HTMLFileSystemProvider } from '@vswork/platform/files/browser/htmlFileSystemProvider.js';
import { WebFileSystemAccess } from '@vswork/platform/files/browser/webFileSystemAccess.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { WebWorkerDescriptor } from '@vswork/platform/webWorker/browser/webWorkerDescriptor.js';
import { IWebWorkerService } from '@vswork/platform/webWorker/browser/webWorkerService.js';

import type { IWorkbenchConstructionOptions } from '../../../browser/web.api.js';
import { IEditorService } from '../../editor/common/editorService.js';
import { IBrowserWorkbenchEnvironmentService } from '../../environment/browser/environmentService.js';
import { IExtensionService } from '../../extensions/common/extensions.js';
import { ILocalFileSearchWorker, LocalFileSearchWorkerHost } from '../common/localFileSearchWorkerTypes.js';
import {
    IFileMatch,
    IFileQuery,
    ISearchComplete,
    ISearchProgressItem,
    ISearchResultProvider,
    ISearchService,
    isFilePatternMatch,
    ITextQuery,
    OneLineRange,
    QueryGlobTester,
    SearchProviderType,
    TextSearchCompleteMessageType,
    TextSearchMatch
} from '../common/search.js';
import { SearchService } from '../common/searchService.js';

export class RemoteSearchService extends SearchService {
    constructor(
        @IModelService modelService: IModelService,
        @IEditorService editorService: IEditorService,
        @ITelemetryService telemetryService: ITelemetryService,
        @ILogService logService: ILogService,
        @IExtensionService extensionService: IExtensionService,
        @IFileService fileService: IFileService,
        @IInstantiationService
        instantiationService: IInstantiationService,
        @IUriIdentityService uriIdentityService: IUriIdentityService,
        @IBrowserWorkbenchEnvironmentService environment: IBrowserWorkbenchEnvironmentService
    ) {
        super(
            modelService,
            editorService,
            telemetryService,
            logService,
            extensionService,
            fileService,
            uriIdentityService
        );
        const searchProvider = this._register(instantiationService.createInstance(LocalFileSearchWorkerClient));
        this.registerSearchResultProvider(Schemas.file, SearchProviderType.file, searchProvider);
        this.registerSearchResultProvider(Schemas.file, SearchProviderType.text, searchProvider);
        const workspace = environment.options?.workspaceSearch;
        if (workspace) {
            const provider = new WorkspaceSearch(workspace);
            this.registerSearchResultProvider('vswork', SearchProviderType.file, provider);
            this.registerSearchResultProvider('vswork', SearchProviderType.text, provider);
        }
    }
}

class WorkspaceSearch implements ISearchResultProvider {
    constructor(private readonly find: NonNullable<IWorkbenchConstructionOptions['workspaceSearch']>) {}

    async clearCache(): Promise<void> {}

    fileSearch(query: IFileQuery, token?: CancellationToken): Promise<ISearchComplete> {
        return this.search(query, token);
    }

    textSearch(query: ITextQuery, progress?: (result: ISearchProgressItem) => void, token?: CancellationToken) {
        return this.search(query, token, progress);
    }

    private async search(
        query: IFileQuery | ITextQuery,
        token?: CancellationToken,
        progress?: (result: ISearchProgressItem) => void
    ) {
        const results: IFileMatch[] = [];
        let count = 0;
        let limitHit = false;
        for (const folder of query.folderQueries) {
            if (token?.isCancellationRequested) {
                break;
            }
            const tester = new QueryGlobTester(query, folder);
            const found = await this.find(
                folder.folder,
                'contentPattern' in query ? query.contentPattern : undefined,
                !folder.disregardIgnoreFiles,
                'filePattern' in query && !query.shouldGlobMatchFilePattern ? query.filePattern : undefined,
                query.ignoreGlobCase || folder.ignoreGlobCase ? undefined :
                    Object.keys({ ...query.includePattern, ...folder.includePattern })
            );
            limitHit ||= found.limited;
            const matches = new Map<string, IFileMatch>();
            for (const hit of found.hits) {
                if (token?.isCancellationRequested) {
                    break;
                }
                const resource = joinPath(folder.folder, hit.path);
                if (!tester.includedInQuerySync(hit.path, basename(resource))) {
                    continue;
                }
                if (
                    !found.filtered &&
                    'filePattern' in query &&
                    query.filePattern &&
                    !isFilePatternMatch(
                        { relativePath: hit.path, searchPath: hit.path },
                        query.filePattern,
                        !query.shouldGlobMatchFilePattern,
                        query.ignoreGlobCase
                    )
                ) {
                    continue;
                }
                if (('exists' in query && query.exists) || count >= (query.maxResults ?? Infinity)) {
                    limitHit = true;
                    break;
                }
                count++;
                const file: IFileMatch = matches.get(hit.path) ?? { resource };
                if (
                    'contentPattern' in query &&
                    hit.text !== undefined &&
                    hit.line !== undefined &&
                    hit.start !== undefined &&
                    hit.end !== undefined
                ) {
                    (file.results ??= []).push(
                        new TextSearchMatch(
                            hit.text,
                            new OneLineRange(hit.line, hit.start, hit.end),
                            query.previewOptions
                        )
                    );
                }
                matches.set(hit.path, file);
            }
            for (const file of matches.values()) {
                results.push(file);
                progress?.(file);
            }
        }
        return { results, limitHit, messages: [] };
    }
}

export class LocalFileSearchWorkerClient extends Disposable implements ISearchResultProvider {
    protected _worker: IWebWorkerClient<ILocalFileSearchWorker> | null;

    private readonly progress = new Map<number, (match: IFileMatch<UriComponents>) => void>();

    private queryId: number = 0;

    constructor(
        @IFileService private fileService: IFileService,
        @IUriIdentityService private uriIdentityService: IUriIdentityService,
        @IWebWorkerService private webWorkerService: IWebWorkerService
    ) {
        super();
        this._worker = null;
    }

    @memoize
    private get fileSystemProvider(): HTMLFileSystemProvider {
        return this.fileService.getProvider(Schemas.file) as HTMLFileSystemProvider;
    }

    fileSearch(query: IFileQuery, token?: CancellationToken) {
        return this.search(query, token);
    }

    textSearch(query: ITextQuery, onProgress?: (p: ISearchProgressItem) => void, token?: CancellationToken) {
        return this.search(query, token, onProgress);
    }

    private async search(
        query: IFileQuery | ITextQuery,
        token?: CancellationToken,
        onProgress?: (p: ISearchProgressItem) => void
    ): Promise<ISearchComplete> {
        try {
            const proxy = this._getOrCreateWorker().proxy;
            const results: IFileMatch[] = [];

            let limitHit = false;

            await Promise.all(
                query.folderQueries.map(async (fq) => {
                    const handle: FileSystemHandle | undefined = await this.fileSystemProvider.getHandle(fq.folder);
                    if (token?.isCancellationRequested) return;
                    if (!handle || !WebFileSystemAccess.isFileSystemDirectoryHandle(handle)) {
                        console.error('Could not get directory handle for ', fq);
                        return;
                    }

                    const queryId = this.queryId++;
                    const ignorePathCasing = this.uriIdentityService.extUri.ignorePathCasing(fq.folder);
                    const cancel = token?.onCancellationRequested(() => proxy.$cancelQuery(queryId)?.catch(onUnexpectedError));
                    try {
                        if ('contentPattern' in query) {
                            if (onProgress) this.progress.set(queryId, match => onProgress({
                                resource: URI.revive(match.resource), results: revive(match.results)
                            }));
                            const found = await proxy.$searchDirectory(handle, query, fq, ignorePathCasing, queryId);
                            for (const match of found.results) results.push(revive(match));
                            limitHit ||= !!found.limitHit;
                        } else {
                            const found = await proxy.$listDirectory(handle, query, fq, ignorePathCasing, queryId);
                            for (const path of found.results) results.push({ resource: URI.joinPath(fq.folder, path) });
                            limitHit ||= !!found.limitHit;
                        }
                    } finally {
                        cancel?.dispose();
                        this.progress.delete(queryId);
                    }
                })
            );

            return { messages: [], results, limitHit };
        } catch (e) {
            console.error('Error performing web worker search', e);
            return {
                results: [],
                messages: [
                    {
                        text: 'contentPattern' in query
                            ? localize('errorSearchText', 'Unable to search with Web Worker text searcher')
                            : localize('errorSearchFile', 'Unable to search with Web Worker file searcher'),
                        type: TextSearchCompleteMessageType.Warning
                    }
                ]
            };
        }
    }

    async clearCache(): Promise<void> {}

    private _getOrCreateWorker(): IWebWorkerClient<ILocalFileSearchWorker> {
        if (!this._worker) {
            try {
                this._worker = this._register(
                    this.webWorkerService.createWorkerClient<ILocalFileSearchWorker>(
                        new WebWorkerDescriptor({
                            esmModuleLocation: FileAccess.asBrowserUri(
                                'vs/workbench/services/search/worker/localFileSearchMain.js'
                            ),
                            label: 'LocalFileSearchWorker'
                        })
                    )
                );
                LocalFileSearchWorkerHost.setChannel(this._worker, {
                    $sendTextSearchMatch: (match, queryId) => this.progress.get(queryId)?.(match)
                });
            } catch (err) {
                logOnceWebWorkerWarning(err);
                throw err;
            }
        }
        return this._worker;
    }
}

registerSingleton(ISearchService, RemoteSearchService, InstantiationType.Delayed);
