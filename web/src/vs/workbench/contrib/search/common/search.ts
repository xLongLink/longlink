/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { groupBy } from '@vswork/core/common/arrays.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { onUnexpectedExternalError } from '@vswork/core/common/errors.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';
import { compare } from '@vswork/core/common/strings.js';
import { isNumber } from '@vswork/core/common/types.js';
import { URI } from '@vswork/core/common/uri.js';
import * as nls from '@vswork/core/nls.js';
import { IRange, Range } from '@vswork/editor/common/core/range.js';
import { Location, ProviderResult, SymbolKind, SymbolTag } from '@vswork/editor/common/languages.js';
import { IMenuService, MenuId, MenuItemAction } from '@vswork/platform/actions/common/actions.js';
import type { IConfigurationNode } from '@vswork/platform/configuration/common/configurationRegistry.js';
import { IContextKeyService, RawContextKey } from '@vswork/platform/contextkey/common/contextkey.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { AnythingQuickAccessProviderRunOptions } from '@vswork/platform/quickinput/common/quickAccess.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { EditorResourceAccessor, SideBySideEditor } from '@/vs/workbench/common/editor.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import {
    ISearchComplete,
    ISearchConfiguration,
    ISearchConfigurationProperties
} from '@/vs/workbench/services/search/common/search.js';

/**
 * Supplies scoped file candidates while the Anything Quick Access provider retains query handling, scoring, sorting, and rendering.
 */
export interface IAnythingQuickAccessFileSearchDelegate {
    search(filePattern: string, token: CancellationToken): Promise<ISearchComplete>;
    getItemDescription?(resource: URI): string | undefined;
}

/**
 * Run options specific to the Anything Quick Access provider.
 */
export interface IAnythingQuickAccessProviderRunOptions extends AnythingQuickAccessProviderRunOptions {
    readonly filesOnly?: boolean;
    readonly includeOpenToSideButton?: boolean;
    readonly fileSearchDelegate?: IAnythingQuickAccessFileSearchDelegate;
}

export interface IWorkspaceSymbol {
    name: string;
    containerName?: string;
    kind: SymbolKind;
    tags?: SymbolTag[];
    location: Location;
}

export interface IWorkspaceSymbolProvider {
    provideWorkspaceSymbols(search: string, token: CancellationToken): ProviderResult<IWorkspaceSymbol[]>;
    resolveWorkspaceSymbol?(item: IWorkspaceSymbol, token: CancellationToken): ProviderResult<IWorkspaceSymbol>;
}

const providers: IWorkspaceSymbolProvider[] = [];
export const WorkspaceSymbolProviderRegistry = {
    register(provider: IWorkspaceSymbolProvider): IDisposable {
        let support: IWorkspaceSymbolProvider | undefined = provider;
        if (support) {
            providers.push(support);
        }

        return {
            dispose() {
                if (support) {
                    const idx = providers.indexOf(support);
                    if (idx >= 0) {
                        providers.splice(idx, 1);
                        support = undefined;
                    }
                }
            }
        };
    },

    all(): IWorkspaceSymbolProvider[] {
        return providers.slice(0);
    }
};

export class WorkspaceSymbolItem {
    constructor(
        readonly symbol: IWorkspaceSymbol,
        readonly provider: IWorkspaceSymbolProvider
    ) {}
}

export async function getWorkspaceSymbols(
    query: string,
    token: CancellationToken = CancellationToken.None
): Promise<WorkspaceSymbolItem[]> {
    const all: WorkspaceSymbolItem[] = [];

    const promises = WorkspaceSymbolProviderRegistry.all().map(async (provider) => {
        try {
            const value = await provider.provideWorkspaceSymbols(query, token);
            if (!value) {
                return;
            }
            for (const symbol of value) {
                all.push(new WorkspaceSymbolItem(symbol, provider));
            }
        } catch (err) {
            onUnexpectedExternalError(err);
        }
    });

    await Promise.all(promises);

    if (token.isCancellationRequested) {
        return [];
    }

    // de-duplicate entries

    function compareItems(a: WorkspaceSymbolItem, b: WorkspaceSymbolItem): number {
        let res = compare(a.symbol.name, b.symbol.name);
        if (res === 0) {
            res = a.symbol.kind - b.symbol.kind;
        }
        if (res === 0) {
            res = compare(a.symbol.location.uri.toString(), b.symbol.location.uri.toString());
        }
        if (res === 0) {
            if (a.symbol.location.range && b.symbol.location.range) {
                if (!Range.areIntersecting(a.symbol.location.range, b.symbol.location.range)) {
                    res = Range.compareRangesUsingStarts(a.symbol.location.range, b.symbol.location.range);
                }
            } else if (a.provider.resolveWorkspaceSymbol && !b.provider.resolveWorkspaceSymbol) {
                res = -1;
            } else if (!a.provider.resolveWorkspaceSymbol && b.provider.resolveWorkspaceSymbol) {
                res = 1;
            }
        }
        if (res === 0) {
            res = compare(a.symbol.containerName ?? '', b.symbol.containerName ?? '');
        }
        return res;
    }

    return groupBy(all, compareItems)
        .map((group) => group[0])
        .flat();
}

export interface IWorkbenchSearchConfigurationProperties extends ISearchConfigurationProperties {
    quickOpen?: {
        includeSymbols?: boolean;
        includeHistory?: boolean;
        history?: { filterSortOrder?: 'default' | 'recency' };
    };
}

export interface IWorkbenchSearchConfiguration extends ISearchConfiguration {
    search: IWorkbenchSearchConfigurationProperties;
}

/**
 * Helper to return all opened editors with resources not belonging to the currently opened workspace.
 */
export function getOutOfWorkspaceEditorResources(accessor: ServicesAccessor): URI[] {
    const editorService = accessor.get(IEditorService);
    const contextService = accessor.get(IWorkspaceContextService);
    const fileService = accessor.get(IFileService);

    const resources = editorService.editors
        .map((editor) => EditorResourceAccessor.getOriginalUri(editor, { supportSideBySide: SideBySideEditor.PRIMARY }))
        .filter(
            (resource) => !!resource && !contextService.isInsideWorkspace(resource) && fileService.hasProvider(resource)
        );

    return resources as URI[];
}

// Supports patterns of <path><#|:|(><line><#|:|,><col?>> optionally followed by a range suffix <-<endLine><#|:|,><endCol?>>
const LINE_COLON_PATTERN = /\s?[#:(](?:line )?(\d*)(?:[#:,](\d*))?(?:-(\d*)(?:[#:,](\d*))?)?\)?:?\s*$/;

export interface IFilterAndRange {
    filter: string;
    range: IRange;
}

export function extractRangeFromFilter(filter: string, unless?: string[]): IFilterAndRange | undefined {
    // Ignore when the unless character not the first character or is before the line colon pattern
    if (
        !filter ||
        unless?.some((value) => {
            const unlessCharPos = filter.indexOf(value);
            return (
                unlessCharPos === 0 ||
                (unlessCharPos > 0 && !LINE_COLON_PATTERN.test(filter.substring(unlessCharPos + 1)))
            );
        })
    ) {
        return undefined;
    }

    let range: IRange | undefined = undefined;

    // Find Line/Column number from search value using RegExp
    const patternMatch = LINE_COLON_PATTERN.exec(filter);

    if (patternMatch) {
        const startLineNumber = parseInt(patternMatch[1] ?? '', 10);

        // Line Number
        if (isNumber(startLineNumber)) {
            range = { startLineNumber: startLineNumber, startColumn: 1, endLineNumber: startLineNumber, endColumn: 1 };

            // Column Number
            const startColumn = parseInt(patternMatch[2] ?? '', 10);
            if (isNumber(startColumn)) {
                range = {
                    startLineNumber: range.startLineNumber,
                    startColumn: startColumn,
                    endLineNumber: range.endLineNumber,
                    endColumn: startColumn
                };
            }

            // End Line Number (range selection, e.g. "20-40")
            const endLineNumber = parseInt(patternMatch[3] ?? '', 10);
            if (isNumber(endLineNumber)) {
                // End Column Number (e.g. "20:3-40:5"), defaults to the start of the end line
                const endColumn = parseInt(patternMatch[4] ?? '', 10);
                range = {
                    startLineNumber: range.startLineNumber,
                    startColumn: range.startColumn,
                    endLineNumber: endLineNumber,
                    endColumn: isNumber(endColumn) ? endColumn : 1
                };
            }
        }

        // User has typed "something:" or "something#" without a line number, in this case treat as start of file
        else if (patternMatch[1] === '') {
            range = { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 };
        }
    }

    if (patternMatch && range) {
        return {
            filter: filter.substr(0, patternMatch.index), // clear range suffix from search value
            range
        };
    }

    return undefined;
}

export enum SearchUIState {
    Idle,
    Searching,
    SlowSearch
}

export const SearchStateKey = new RawContextKey<SearchUIState>('searchState', SearchUIState.Idle);

export interface NotebookPriorityInfo {
    isFromSettings: boolean;
    filenamePatterns: string[];
}

export const searchConfigurationNode: IConfigurationNode = {
    id: 'search',
    order: 13,
    title: nls.localize('searchConfigurationTitle', 'Search'),
    type: 'object',
    properties: {}
};

/**
 * The actions that other features offer for a search that finds nothing, in
 * {@link MenuId.SearchNoResults}. They run with the query.
 */
export function getSearchNoResultsActions(
    menuService: IMenuService,
    contextKeyService: IContextKeyService,
    query: string
): MenuItemAction[] {
    return menuService
        .getMenuActions(MenuId.SearchNoResults, contextKeyService, { arg: query })
        .flatMap(([, actions]) => actions)
        .filter((action): action is MenuItemAction => action instanceof MenuItemAction && action.enabled);
}
