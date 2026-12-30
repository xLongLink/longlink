/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '@vswork/core/common/event.js';
import { isEmptyObject } from '@vswork/core/common/types.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';

export interface ISearchHistoryService {
    readonly _serviceBrand: undefined;
    readonly onDidClearHistory: Event<void>;
    clearHistory(): void;
    load(): ISearchHistoryValues;
    save(history: ISearchHistoryValues): void;
}

export const ISearchHistoryService = createDecorator<ISearchHistoryService>('searchHistoryService');

export interface ISearchHistoryValues {
    search?: string[];
    replace?: string[];
    include?: string[];
    exclude?: string[];
}

export class SearchHistoryService implements ISearchHistoryService {
    declare readonly _serviceBrand: undefined;

    public static readonly SEARCH_HISTORY_KEY = 'workbench.search.history';

    private readonly _onDidClearHistory = new Emitter<void>();
    readonly onDidClearHistory: Event<void> = this._onDidClearHistory.event;

    constructor(@IStorageService private readonly storageService: IStorageService) {}

    clearHistory(): void {
        this.storageService.remove(SearchHistoryService.SEARCH_HISTORY_KEY, StorageScope.WORKSPACE);
        this._onDidClearHistory.fire();
    }

    load(): ISearchHistoryValues {
        try {
            return (
                this.storageService.getObject<ISearchHistoryValues>(
                    SearchHistoryService.SEARCH_HISTORY_KEY,
                    StorageScope.WORKSPACE
                ) || {}
            );
        } catch {
            return {};
        }
    }

    save(history: ISearchHistoryValues): void {
        if (isEmptyObject(history)) {
            this.storageService.remove(SearchHistoryService.SEARCH_HISTORY_KEY, StorageScope.WORKSPACE);
        } else {
            this.storageService.store(
                SearchHistoryService.SEARCH_HISTORY_KEY,
                JSON.stringify(history),
                StorageScope.WORKSPACE,
                StorageTarget.USER
            );
        }
    }
}
