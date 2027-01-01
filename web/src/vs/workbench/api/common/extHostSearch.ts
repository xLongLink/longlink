/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { revive } from '@vswork/core/common/marshalling.js';
import { URI, UriComponents } from '@vswork/core/common/uri.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import type * as vscode from 'vscode';

import { FileSearchManager } from '@/vs/workbench/services/search/common/fileSearchManager.js';
import {
    IAITextQuery,
    IFileQuery,
    IFolderQuery,
    IRawAITextQuery,
    IRawFileQuery,
    IRawQuery,
    IRawTextQuery,
    ISearchCompleteStats,
    ITextQuery
} from '@/vs/workbench/services/search/common/search.js';
import {
    OldFileSearchProviderConverter,
    OldTextSearchProviderConverter
} from '@/vs/workbench/services/search/common/searchExtConversionTypes.js';
import { TextSearchManager } from '@/vs/workbench/services/search/common/textSearchManager.js';
import { ExtHostSearchShape, MainContext, MainThreadSearchShape } from '@/vs/workbench/api/common/extHost.protocol.js';
import { IExtHostRpcService } from '@/vs/workbench/api/common/extHostRpcService.js';
import { IURITransformerService } from '@/vs/workbench/api/common/extHostUriTransformerService.js';

export interface IExtHostSearch extends ExtHostSearchShape {
    registerTextSearchProviderOld(scheme: string, provider: vscode.TextSearchProvider): IDisposable;
    registerFileSearchProviderOld(scheme: string, provider: vscode.FileSearchProvider): IDisposable;
    registerTextSearchProvider(scheme: string, provider: vscode.TextSearchProvider2): IDisposable;
    registerFileSearchProvider(scheme: string, provider: vscode.FileSearchProvider2): IDisposable;
    doInternalFileSearchWithCustomCallback(
        query: IFileQuery,
        token: CancellationToken,
        handleFileMatch: (data: URI[]) => void
    ): Promise<ISearchCompleteStats>;
}

export const IExtHostSearch = createDecorator<IExtHostSearch>('IExtHostSearch');

export class ExtHostSearch implements IExtHostSearch {
    protected readonly _proxy: MainThreadSearchShape;
    protected _handlePool: number;

    private readonly _textSearchProvider: Map<number, vscode.TextSearchProvider2>;
    private readonly _textSearchUsedSchemes: Set<string>;

    private readonly _fileSearchProvider: Map<number, vscode.FileSearchProvider2>;
    private readonly _fileSearchUsedSchemes: Set<string>;

    private readonly _fileSearchManager: FileSearchManager;

    constructor(
        @IExtHostRpcService private extHostRpc: IExtHostRpcService,
        @IURITransformerService protected _uriTransformer: IURITransformerService,
        @ILogService protected _logService: ILogService
    ) {
        this._proxy = this.extHostRpc.getProxy(MainContext.MainThreadSearch);
        this._handlePool = 0;
        this._textSearchProvider = new Map<number, vscode.TextSearchProvider2>();
        this._textSearchUsedSchemes = new Set<string>();
        this._fileSearchProvider = new Map<number, vscode.FileSearchProvider2>();
        this._fileSearchUsedSchemes = new Set<string>();
        this._fileSearchManager = new FileSearchManager();
    }

    protected _transformScheme(scheme: string): string {
        return this._uriTransformer.transformOutgoingScheme(scheme);
    }

    registerTextSearchProviderOld(scheme: string, provider: vscode.TextSearchProvider): IDisposable {
        if (this._textSearchUsedSchemes.has(scheme)) {
            throw new Error(`a text search provider for the scheme '${scheme}' is already registered`);
        }

        this._textSearchUsedSchemes.add(scheme);
        const handle = this._handlePool++;
        this._textSearchProvider.set(handle, new OldTextSearchProviderConverter(provider));
        this._proxy.$registerTextSearchProvider(handle, this._transformScheme(scheme));
        return toDisposable(() => {
            this._textSearchUsedSchemes.delete(scheme);
            this._textSearchProvider.delete(handle);
            this._proxy.$unregisterProvider(handle);
        });
    }

    registerTextSearchProvider(scheme: string, provider: vscode.TextSearchProvider2): IDisposable {
        if (this._textSearchUsedSchemes.has(scheme)) {
            throw new Error(`a text search provider for the scheme '${scheme}' is already registered`);
        }

        this._textSearchUsedSchemes.add(scheme);
        const handle = this._handlePool++;
        this._textSearchProvider.set(handle, provider);
        this._proxy.$registerTextSearchProvider(handle, this._transformScheme(scheme));
        return toDisposable(() => {
            this._textSearchUsedSchemes.delete(scheme);
            this._textSearchProvider.delete(handle);
            this._proxy.$unregisterProvider(handle);
        });
    }

    registerFileSearchProviderOld(scheme: string, provider: vscode.FileSearchProvider): IDisposable {
        if (this._fileSearchUsedSchemes.has(scheme)) {
            throw new Error(`a file search provider for the scheme '${scheme}' is already registered`);
        }

        this._fileSearchUsedSchemes.add(scheme);
        const handle = this._handlePool++;
        this._fileSearchProvider.set(handle, new OldFileSearchProviderConverter(provider));
        this._proxy.$registerFileSearchProvider(handle, this._transformScheme(scheme));
        return toDisposable(() => {
            this._fileSearchUsedSchemes.delete(scheme);
            this._fileSearchProvider.delete(handle);
            this._proxy.$unregisterProvider(handle);
        });
    }

    registerFileSearchProvider(scheme: string, provider: vscode.FileSearchProvider2): IDisposable {
        if (this._fileSearchUsedSchemes.has(scheme)) {
            throw new Error(`a file search provider for the scheme '${scheme}' is already registered`);
        }

        this._fileSearchUsedSchemes.add(scheme);
        const handle = this._handlePool++;
        this._fileSearchProvider.set(handle, provider);
        this._proxy.$registerFileSearchProvider(handle, this._transformScheme(scheme));
        return toDisposable(() => {
            this._fileSearchUsedSchemes.delete(scheme);
            this._fileSearchProvider.delete(handle);
            this._proxy.$unregisterProvider(handle);
        });
    }

    $provideFileSearchResults(
        handle: number,
        session: number,
        rawQuery: IRawFileQuery,
        token: vscode.CancellationToken
    ): Promise<ISearchCompleteStats> {
        const query = reviveQuery(rawQuery);
        const provider = this._fileSearchProvider.get(handle);
        if (provider) {
            return this._fileSearchManager.fileSearch(
                query,
                provider,
                (batch) => {
                    this._proxy.$handleFileMatch(
                        handle,
                        session,
                        batch.map((p) => p.resource)
                    );
                },
                token
            );
        } else {
            throw new Error('unknown provider: ' + handle);
        }
    }

    doInternalFileSearchWithCustomCallback(
        _query: IFileQuery,
        _token: CancellationToken,
        _handleFileMatch: (data: URI[]) => void
    ): Promise<ISearchCompleteStats> {
        return Promise.resolve({ messages: [] });
    }

    $clearCache(cacheKey: string): Promise<void> {
        this._fileSearchManager.clearCache(cacheKey);

        return Promise.resolve(undefined);
    }

    $provideTextSearchResults(
        handle: number,
        session: number,
        rawQuery: IRawTextQuery,
        token: vscode.CancellationToken
    ): Promise<ISearchCompleteStats> {
        const provider = this._textSearchProvider.get(handle);
        if (!provider || !provider.provideTextSearchResults) {
            throw new Error(`Unknown Text Search Provider ${handle}`);
        }

        const query = reviveQuery(rawQuery);
        const engine = this.createTextSearchManager(query, provider);
        return engine.search((progress) => this._proxy.$handleTextMatch(handle, session, progress), token);
    }

    $enableExtensionHostSearch(): void {}

    protected createTextSearchManager(query: ITextQuery, provider: vscode.TextSearchProvider2): TextSearchManager {
        return new TextSearchManager(
            { query, provider },
            { readdir: (_resource) => Promise.resolve([]), toCanonicalName: (encoding) => encoding },
            'textSearchProvider'
        );
    }
}

export function reviveQuery<U extends IRawQuery>(
    rawQuery: U
): U extends IRawTextQuery ? ITextQuery : U extends IRawAITextQuery ? IAITextQuery : IFileQuery;
export function reviveQuery(rawQuery: IRawQuery): ITextQuery | IAITextQuery | IFileQuery {
    return {
        ...rawQuery,
        ...{
            folderQueries: rawQuery.folderQueries && rawQuery.folderQueries.map(reviveFolderQuery),
            extraFileResources:
                rawQuery.extraFileResources && rawQuery.extraFileResources.map((components) => URI.revive(components))
        }
    };
}

function reviveFolderQuery(rawFolderQuery: IFolderQuery<UriComponents>): IFolderQuery<URI> {
    return revive(rawFolderQuery);
}
