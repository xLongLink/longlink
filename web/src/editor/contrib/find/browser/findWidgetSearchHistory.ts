/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@/base/common/errors.js';
import { Emitter } from '@/base/common/event.js';
import { IHistory } from '@/base/common/history.js';
import { isStringArray } from '@/base/common/types.js';
import { IStorageService, StorageScope, StorageTarget } from '@/platform/storage/common/storage.js';

export abstract class WidgetHistory implements IHistory<string> {
    private inMemoryValues = new Set<string>();
    private readonly changeEmitter = new Emitter<string[]>();
    readonly onDidChange = this.changeEmitter.event;

    protected static cache<T extends WidgetHistory>(History: new (storage: IStorageService) => T) {
        const instances = new WeakMap<IStorageService, T>();
        return (storage: IStorageService): T => {
            let history = instances.get(storage);
            if (!history) {
                history = new History(storage);
                instances.set(storage, history);
            }
            return history;
        };
    }

    protected constructor(
        private readonly storageService: IStorageService,
        private readonly key: string
    ) {
        this.load();
    }

    delete(t: string): boolean {
        const result = this.inMemoryValues.delete(t);
        this.save().catch(onUnexpectedError);
        return result;
    }

    add(t: string): this {
        this.inMemoryValues.add(t);
        this.save().catch(onUnexpectedError);
        return this;
    }

    has(t: string): boolean {
        return this.inMemoryValues.has(t);
    }

    clear(): void {
        this.inMemoryValues.clear();
        this.save().catch(onUnexpectedError);
    }

    forEach(callbackfn: (value: string, value2: string, set: Set<string>) => void, _thisArg?: unknown): void {
        // fetch latest from storage
        this.load();
        return this.inMemoryValues.forEach(callbackfn);
    }

    replace(t: string[]): void {
        this.inMemoryValues = new Set(t);
        this.save().catch(onUnexpectedError);
    }

    load() {
        let result: string[] | undefined;
        const raw = this.storageService.get(this.key, StorageScope.WORKSPACE);

        if (raw) {
            try {
                const history: unknown = JSON.parse(raw);
                if (isStringArray(history)) {
                    result = history;
                }
            } catch {
                // Invalid data
            }
        }

        this.inMemoryValues = new Set(result);
    }

    async save(): Promise<void> {
        const elements = [...this.inMemoryValues];
        this.storageService.store(this.key, JSON.stringify(elements), StorageScope.WORKSPACE, StorageTarget.USER);
        this.changeEmitter.fire(elements);
    }
}

export class FindWidgetSearchHistory extends WidgetHistory {
    static readonly FIND_HISTORY_KEY = 'workbench.find.history';
    static readonly getOrCreate = this.cache(FindWidgetSearchHistory);

    constructor(@IStorageService storageService: IStorageService) {
        super(storageService, FindWidgetSearchHistory.FIND_HISTORY_KEY);
    }
}
