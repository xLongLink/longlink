/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Event } from '@vswork/core/common/event.js';
import { URI } from '@vswork/core/common/uri.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { IFileService, IFileStatWithPartialMetadata } from '@vswork/platform/files/common/files.js';
import { IProgress, IProgressStep } from '@vswork/platform/progress/common/progress.js';

import { ReplacePattern } from '@/vs/workbench/services/search/common/replace.js';
import {
    IFileMatch,
    ISearchComplete,
    ISearchProgressItem,
    ISearchRange,
    ITextQuery,
    ITextSearchQuery,
    ITextSearchResult
} from '@/vs/workbench/services/search/common/search.js';
import { NotebookEditorWidget } from '@/vs/workbench/contrib/notebook/browser/notebookEditorWidget.js';
import { RangeHighlightDecorations } from '@/vs/workbench/contrib/search/browser/searchTreeModel/rangeDecorations.js';

export type FileMatchOrMatch = ISearchTreeFileMatch | ISearchTreeMatch;

export type RenderableMatch = ITextSearchHeading | ISearchTreeFolderMatch | ISearchTreeFileMatch | ISearchTreeMatch;
export function arrayContainsElementOrParent(element: RenderableMatch, testArray: RenderableMatch[]): boolean {
    while (!testArray.includes(element)) {
        const parent = element.parent();
        if (isSearchResult(parent)) {
            return false;
        }
        element = parent;
    }
    return true;
}

export interface IChangeEvent {
    elements: ISearchTreeFileMatch[];
    added?: boolean;
    removed?: boolean;
    clearingAll?: boolean;
}
export enum SearchModelLocation {
    PANEL,
    QUICK_ACCESS
}

export const PLAIN_TEXT_SEARCH__RESULT_ID = 'plainTextSearch';
export const AI_TEXT_SEARCH_RESULT_ID = 'aiTextSearch';

export function createParentList(element: RenderableMatch): RenderableMatch[] {
    const parentArray: RenderableMatch[] = [];
    let currElement: RenderableMatch | ITextSearchHeading = element;

    while (!isTextSearchHeading(currElement)) {
        parentArray.push(currElement);
        currElement = currElement.parent();
    }

    return parentArray;
}

export const SEARCH_MODEL_PREFIX = 'SEARCH_MODEL_';
export const SEARCH_RESULT_PREFIX = 'SEARCH_RESULT_';
export const TEXT_SEARCH_HEADING_PREFIX = 'TEXT_SEARCH_HEADING_';
export const FOLDER_MATCH_PREFIX = 'FOLDER_MATCH_';
export const FILE_MATCH_PREFIX = 'FILE_MATCH_';
export const MATCH_PREFIX = 'MATCH_';

export function mergeSearchResultEvents(events: IChangeEvent[]): IChangeEvent {
    const retEvent: IChangeEvent = { elements: [], added: false, removed: false };
    events.forEach((e) => {
        if (e.added) {
            retEvent.added = true;
        }

        if (e.removed) {
            retEvent.removed = true;
        }

        retEvent.elements = retEvent.elements.concat(e.elements);
    });

    return retEvent;
}

export interface ISearchModel {
    readonly onReplaceTermChanged: Event<void>;
    readonly onSearchResultChanged: Event<IChangeEvent>;
    location: SearchModelLocation;
    id(): string;

    getAITextResultProviderName(): Promise<string>;
    isReplaceActive(): boolean;
    replaceActive: boolean;
    replacePattern: ReplacePattern | null;
    replaceString: string;
    preserveCase: boolean;
    searchResult: ISearchResult;
    aiSearch(onResultReported: (result: ISearchProgressItem | undefined) => void): Promise<ISearchComplete>;
    hasAIResults: boolean;
    hasPlainResults: boolean;
    search(
        query: ITextQuery,
        onProgress?: (result: ISearchProgressItem) => void,
        callerToken?: CancellationToken
    ): { asyncResults: Promise<ISearchComplete>; syncResults: IFileMatch<URI>[] };
    cancelSearch(cancelledForNewSearch?: boolean): boolean;
    cancelAISearch(cancelledForNewSearch?: boolean): boolean;
    clearAiSearchResults(): void;
    dispose(): void;
}

export interface ISearchResult {
    readonly onChange: Event<IChangeEvent>;
    readonly searchModel: ISearchModel;
    readonly plainTextSearchResult: IPlainTextSearchHeading;
    readonly aiTextSearchResult: ITextSearchHeading;
    readonly children: ITextSearchHeading[];
    readonly hasChildren: boolean;
    readonly isDirty: boolean;
    query: ITextQuery | null;

    batchReplace(elementsToReplace: RenderableMatch[]): Promise<void>;
    batchRemove(elementsToRemove: RenderableMatch[]): void;
    folderMatches(ai?: boolean): ISearchTreeFolderMatch[];
    add(allRaw: IFileMatch[], searchInstanceID: string, ai: boolean, silent?: boolean): void;
    clear(): void;
    remove(
        matches: ISearchTreeFileMatch | ISearchTreeFolderMatch | (ISearchTreeFileMatch | ISearchTreeFolderMatch)[],
        ai?: boolean
    ): void;
    replace(match: ISearchTreeFileMatch): Promise<void>;
    matches(ai?: boolean): ISearchTreeFileMatch[];
    isEmpty(): boolean;
    fileCount(ignoreSemanticSearchResults?: boolean): number;
    count(ignoreSemanticSearchResults?: boolean): number;
    id(): string;
    setCachedSearchComplete(cachedSearchComplete: ISearchComplete | undefined, ai: boolean): void;
    getCachedSearchComplete(ai: boolean): ISearchComplete | undefined;
    toggleHighlights(value: boolean, ai?: boolean): void;
    getRangeHighlightDecorations(ai?: boolean): RangeHighlightDecorations;
    replaceAll(progress: IProgress<IProgressStep>): Promise<void>;
    setAIQueryUsingTextQuery(query?: ITextQuery | null): void;
    dispose(): void;
}

export interface ITextSearchHeading {
    readonly onChange: Event<IChangeEvent>;
    resource: URI | null;
    hidden: boolean;
    cachedSearchComplete: ISearchComplete | undefined;
    hide(): void;
    readonly isAIContributed: boolean;
    id(): string;
    parent(): ISearchResult;
    readonly hasChildren: boolean;
    name(): string;
    readonly isDirty: boolean;
    getFolderMatch(resource: URI): ISearchTreeFolderMatch | undefined;
    add(allRaw: IFileMatch[], searchInstanceID: string, ai: boolean, silent?: boolean): void;
    remove(
        matches: ISearchTreeFileMatch | ISearchTreeFolderMatch | (ISearchTreeFileMatch | ISearchTreeFolderMatch)[],
        ai?: boolean
    ): void;
    groupFilesByFolder(fileMatches: ISearchTreeFileMatch[]): {
        byFolder: Map<URI, ISearchTreeFileMatch[]>;
        other: ISearchTreeFileMatch[];
    };
    isEmpty(): boolean;
    findFolderSubstr(resource: URI): ISearchTreeFolderMatch | undefined;
    query: ITextSearchQuery | null;
    folderMatches(): ISearchTreeFolderMatch[];
    matches(): ISearchTreeFileMatch[];
    showHighlights: boolean;
    toggleHighlights(value: boolean): void;
    rangeHighlightDecorations: RangeHighlightDecorations;
    fileCount(): number;
    count(): number;
    clear(clearAll: boolean): void;
    dispose(): void;
}

export interface IPlainTextSearchHeading extends ITextSearchHeading {
    replace(match: ISearchTreeFileMatch): Promise<void>;
    replaceAll(progress: IProgress<IProgressStep>): Promise<void>;
}

export interface ISearchTreeFolderMatch {
    readonly onChange: Event<IChangeEvent>;
    readonly onDispose: Event<void>;
    id(): string;
    resource: URI | null;
    index(): number;
    name(): string;
    count(): number;
    hasChildren: boolean;
    parent(): ISearchTreeFolderMatch | ITextSearchHeading;
    matches(): (ISearchTreeFileMatch | ISearchTreeFolderMatchWithResource)[];
    allDownstreamFileMatches(): ISearchTreeFileMatch[];
    remove(
        matches:
            | ISearchTreeFileMatch
            | ISearchTreeFolderMatchWithResource
            | (ISearchTreeFileMatch | ISearchTreeFolderMatchWithResource)[]
    ): void;
    addFileMatch(raw: IFileMatch[], silent: boolean, searchInstanceID: string): void;
    isEmpty(): boolean;
    clear(clearingAll?: boolean): void;
    showHighlights: boolean;
    searchModel: ISearchModel;
    query: ITextSearchQuery | null;
    replace(match: ISearchTreeFileMatch): Promise<void>;
    replacingAll: boolean;
    bindModel(model: ITextModel): void;
    getDownstreamFileMatch(uri: URI): ISearchTreeFileMatch | null;
    replaceAll(): Promise<void>;
    recursiveFileCount(): number;
    doRemoveFile(
        fileMatches: ISearchTreeFileMatch[],
        dispose?: boolean,
        trigger?: boolean,
        keepReadonly?: boolean
    ): void;
    unbindNotebookEditorWidget(editor: NotebookEditorWidget, resource: URI): void;
    bindNotebookEditorWidget(editor: NotebookEditorWidget, resource: URI): Promise<void>;
    unbindNotebookEditorWidget(editor: NotebookEditorWidget, resource: URI): void;
    hasOnlyReadOnlyMatches(): boolean;
    fileMatchesIterator(): IterableIterator<ISearchTreeFileMatch>;
    folderMatchesIterator(): IterableIterator<ISearchTreeFolderMatchWithResource>;
    recursiveFileCount(): number;
    recursiveMatchCount(): number;
    dispose(): void;
    isAIContributed(): boolean;
}

export interface ISearchTreeFolderMatchWithResource extends ISearchTreeFolderMatch {
    resource: URI;
}

export interface ISearchTreeFolderMatchWorkspaceRoot extends ISearchTreeFolderMatchWithResource {
    createAndConfigureFileMatch(rawFileMatch: IFileMatch<URI>, searchInstanceID: string): ISearchTreeFileMatch;
}

export interface ISearchTreeFolderMatchNoRoot extends ISearchTreeFolderMatch {
    createAndConfigureFileMatch(rawFileMatch: IFileMatch<URI>, searchInstanceID: string): ISearchTreeFileMatch;
}

export interface ISearchTreeFileMatch {
    id(): string;
    resource: URI;
    onChange: Event<{ didRemove?: boolean; forceUpdateModel?: boolean }>;
    hasChildren: boolean;
    readonly onDispose: Event<void>;
    name(): string;
    count(): number;
    hasOnlyReadOnlyMatches(): boolean;
    matches(): ISearchTreeMatch[];
    updateHighlights(): void;
    getSelectedMatch(): ISearchTreeMatch | null;
    parent(): ISearchTreeFolderMatch;
    bindModel(model: ITextModel): void;
    hasReadonlyMatches(): boolean;
    addContext(results: ITextSearchResult[] | undefined): void;
    add(match: ISearchTreeMatch, trigger?: boolean): void;
    replace(toReplace: ISearchTreeMatch): Promise<void>;
    remove(matches: ISearchTreeMatch | ISearchTreeMatch[]): void;
    setSelectedMatch(match: ISearchTreeMatch | null): void;
    fileStat: IFileStatWithPartialMetadata | undefined;
    resolveFileStat(fileService: IFileService): Promise<void>;
    textMatches(): ISearchTreeMatch[];
    readonly context: Map<number, string>;
    readonly closestRoot: ISearchTreeFolderMatchWorkspaceRoot | null;
    isMatchSelected(match: ISearchTreeMatch): boolean;
    dispose(): void;
}

export interface ISearchTreeMatch {
    id(): string;
    parent(): ISearchTreeFileMatch;
    text(): string;
    range(): Range;
    preview(): { before: string; fullBefore: string; inside: string; after: string };
    replaceString: string;
    fullMatchText(includeSurrounding?: boolean): string;
    rangeInPreview(): ISearchRange;
    fullPreviewLines(): string[];
    getMatchString(): string;
    isReadonly: boolean;
}

export function hasSearchMethod<K extends string>(obj: unknown, key: K): obj is Record<K, () => unknown> {
    return typeof obj === 'object' && obj !== null && typeof Reflect.get(obj, key) === 'function';
}

function hasSearchId(obj: unknown, prefix: string): boolean {
    if (!hasSearchMethod(obj, 'id')) {
        return false;
    }
    const id = obj.id();
    return typeof id === 'string' && id.startsWith(prefix);
}

export function isSearchModel(obj: unknown): obj is ISearchModel {
    return hasSearchId(obj, SEARCH_MODEL_PREFIX);
}

export function isSearchResult(obj: unknown): obj is ISearchResult {
    return hasSearchId(obj, SEARCH_RESULT_PREFIX);
}

export function isTextSearchHeading(obj: unknown): obj is ITextSearchHeading {
    return hasSearchId(obj, TEXT_SEARCH_HEADING_PREFIX);
}

export function isPlainTextSearchHeading(obj: unknown): obj is IPlainTextSearchHeading {
    return isTextSearchHeading(obj) && hasSearchMethod(obj, 'replace') && hasSearchMethod(obj, 'replaceAll');
}

export function isSearchTreeFolderMatch(obj: unknown): obj is ISearchTreeFolderMatch {
    return hasSearchId(obj, FOLDER_MATCH_PREFIX);
}

export function isSearchTreeFolderMatchWithResource(obj: unknown): obj is ISearchTreeFolderMatchWithResource {
    return isSearchTreeFolderMatch(obj) && obj.resource instanceof URI;
}

export function isSearchTreeFolderMatchWorkspaceRoot(obj: unknown): obj is ISearchTreeFolderMatchWorkspaceRoot {
    return isSearchTreeFolderMatchWithResource(obj) && hasSearchMethod(obj, 'createAndConfigureFileMatch');
}

export function isSearchTreeFolderMatchNoRoot(obj: unknown): obj is ISearchTreeFolderMatchNoRoot {
    return isSearchTreeFolderMatch(obj) && hasSearchMethod(obj, 'createAndConfigureFileMatch');
}

export function isSearchTreeFileMatch(obj: unknown): obj is ISearchTreeFileMatch {
    return hasSearchId(obj, FILE_MATCH_PREFIX);
}

export function isSearchTreeMatch(obj: unknown): obj is ISearchTreeMatch {
    return hasSearchId(obj, MATCH_PREFIX);
}

export function isSearchHeader(obj: unknown): boolean {
    return isTextSearchHeading(obj);
}

export function getFileMatches(
    matches: (ISearchTreeFileMatch | ISearchTreeFolderMatchWithResource)[]
): ISearchTreeFileMatch[] {
    const folderMatches: ISearchTreeFolderMatchWithResource[] = [];
    const fileMatches: ISearchTreeFileMatch[] = [];
    matches.forEach((e) => {
        if (isSearchTreeFileMatch(e)) {
            fileMatches.push(e);
        } else {
            folderMatches.push(e);
        }
    });

    return fileMatches.concat(folderMatches.map((e) => e.allDownstreamFileMatches()).flat());
}
