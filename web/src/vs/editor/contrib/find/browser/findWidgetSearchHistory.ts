/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { IHistory } from '@vswork/core/common/history.js';
import { isStringArray } from '@vswork/core/common/types.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';

export class FindWidgetSearchHistory implements IHistory<string> {
    public static readonly FIND_HISTORY_KEY = 'workbench.find.history';
    private inMemoryValues: Set<string> = new Set();
    public onDidChange?: Event<string[]>;
    private _onDidChangeEmitter: Emitter<string[]>;

    private static _instance: FindWidgetSearchHistory | null = null;

    static getOrCreate(storageService: IStorageService): FindWidgetSearchHistory {
        if (!FindWidgetSearchHistory._instance) {
            FindWidgetSearchHistory._instance = new FindWidgetSearchHistory(storageService);
        }
        return FindWidgetSearchHistory._instance;
    }

    constructor(@IStorageService private readonly storageService: IStorageService) {
        this._onDidChangeEmitter = new Emitter<string[]>();
        this.onDidChange = this._onDidChangeEmitter.event;
        this.load();
    }

    delete(t: string): boolean {
        const result = this.inMemoryValues.delete(t);
        this.save()?.catch(onUnexpectedError);
        return result;
    }

    add(t: string): this {
        this.inMemoryValues.add(t);
        this.save()?.catch(onUnexpectedError);
        return this;
    }

    has(t: string): boolean {
        return this.inMemoryValues.has(t);
    }

    clear(): void {
        this.inMemoryValues.clear();
        this.save()?.catch(onUnexpectedError);
    }

    forEach(callbackfn: (value: string, value2: string, set: Set<string>) => void, _thisArg?: unknown): void {
        // fetch latest from storage
        this.load();
        return this.inMemoryValues.forEach(callbackfn);
    }
    replace?(t: string[]): void {
        this.inMemoryValues = new Set(t);
        this.save()?.catch(onUnexpectedError);
    }

    load() {
        let result: string[] | undefined;
        const raw = this.storageService.get(FindWidgetSearchHistory.FIND_HISTORY_KEY, StorageScope.WORKSPACE);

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

        this.inMemoryValues = new Set(result || []);
    }

    // Run saves async
    save(): Promise<void> {
        const elements: string[] = [];
        this.inMemoryValues.forEach((e) => elements.push(e));
        return new Promise<void>((resolve) => {
            this.storageService.store(
                FindWidgetSearchHistory.FIND_HISTORY_KEY,
                JSON.stringify(elements),
                StorageScope.WORKSPACE,
                StorageTarget.USER
            );
            this._onDidChangeEmitter.fire(elements);
            resolve();
        });
    }
}
