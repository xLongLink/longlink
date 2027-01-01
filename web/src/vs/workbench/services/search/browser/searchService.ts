/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { joinPath } from '@vswork/core/common/resources.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';

import type { IWorkbenchConstructionOptions } from '@/vs/workbench/browser/web.api.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { IBrowserWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/browser/environmentService.js';
import { IExtensionService } from '@/vs/workbench/services/extensions/common/extensions.js';
import {
    IFileMatch,
    IFileQuery,
    ISearchComplete,
    ISearchProgressItem,
    ISearchResultProvider,
    ISearchService,
    ITextQuery,
    OneLineRange,
    SearchProviderType,
    TextSearchMatch
} from '@/vs/workbench/services/search/common/search.js';
import { SearchService } from '@/vs/workbench/services/search/common/searchService.js';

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
            const content = 'contentPattern' in query ? query.contentPattern : undefined;
            const enabled = (patterns: Record<string, unknown>) => Object.keys(patterns).filter(key => patterns[key] === true);
            const exclude = folder.excludePattern?.length
                ? folder.excludePattern.flatMap(({ pattern }) => enabled({ ...query.excludePattern, ...pattern }))
                : enabled(query.excludePattern ?? {});
            const found = await this.find(folder.folder, {
                pattern: content?.pattern,
                regex: content?.isRegExp,
                sensitive: content?.isCaseSensitive,
                word: content?.isWordMatch,
                ignore: !folder.disregardIgnoreFiles,
                fuzzy: 'filePattern' in query && !query.shouldGlobMatchFilePattern ? query.filePattern : undefined,
                glob: 'filePattern' in query && query.shouldGlobMatchFilePattern ? query.filePattern : undefined,
                include: query.includePattern || folder.includePattern ? enabled({ ...query.includePattern, ...folder.includePattern }) : undefined,
                exclude,
                ignoreGlobCase: query.ignoreGlobCase || folder.ignoreGlobCase,
                limit: 'exists' in query && query.exists ? 0 : query.maxResults === undefined ? undefined : query.maxResults - count
            }, token);
            limitHit ||= found.limited;
            const matches = new Map<string, IFileMatch>();
            for (const hit of found.hits) {
                if (token?.isCancellationRequested) {
                    break;
                }
                const resource = joinPath(folder.folder, hit.path);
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
