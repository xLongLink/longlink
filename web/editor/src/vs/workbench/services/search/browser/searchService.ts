/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { basename, joinPath } from '@vswork/core/common/resources.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';

import type { IWorkbenchConstructionOptions } from '../../../browser/web.api.js';
import { IEditorService } from '../../editor/common/editorService.js';
import { IBrowserWorkbenchEnvironmentService } from '../../environment/browser/environmentService.js';
import { IExtensionService } from '../../extensions/common/extensions.js';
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

registerSingleton(ISearchService, RemoteSearchService, InstantiationType.Delayed);
