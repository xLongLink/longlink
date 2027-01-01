/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { runWhenWindowIdle } from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { Event } from '@vswork/core/common/event.js';
import { LRUCache } from '@vswork/core/common/map.js';
import { isArrayOf, isNumber } from '@vswork/core/common/types.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import {
    IStorageService,
    StorageScope,
    StorageTarget,
    WillSaveStateReason
} from '@vswork/platform/storage/common/storage.js';

import { Range } from '@/vs/editor/common/core/range.js';
import { CodeLens, CodeLensList, CodeLensProvider } from '@/vs/editor/common/languages.js';
import { ITextModel } from '@/vs/editor/common/model.js';
import { CodeLensModel } from '@/vs/editor/contrib/codelens/browser/codelens.js';

export const ICodeLensCache = createDecorator<ICodeLensCache>('ICodeLensCache');

export interface ICodeLensCache {
    readonly _serviceBrand: undefined;
    put(model: ITextModel, data: CodeLensModel): void;
    get(model: ITextModel): CodeLensModel | undefined;
    delete(model: ITextModel): void;
}

interface ISerializedCacheData {
    lineCount: number;
    lines: number[];
}

class CacheItem {
    constructor(
        readonly lineCount: number,
        readonly data: CodeLensModel
    ) {}
}

export class CodeLensCache implements ICodeLensCache {
    declare readonly _serviceBrand: undefined;

    private readonly _fakeProvider = new (class implements CodeLensProvider {
        provideCodeLenses(): CodeLensList {
            throw new Error('not supported');
        }
    })();

    private readonly _cache = new LRUCache<string, CacheItem>(20, 0.75);

    constructor(@IStorageService storageService: IStorageService) {
        // remove old data
        const oldkey = 'codelens/cache';
        runWhenWindowIdle(mainWindow, () => storageService.remove(oldkey, StorageScope.WORKSPACE));

        // restore lens data on start
        const key = 'codelens/cache2';
        const raw = storageService.get(key, StorageScope.WORKSPACE, '{}');
        this._deserialize(raw);

        // store lens data on shutdown
        const onWillSaveStateBecauseOfShutdown = Event.filter(
            storageService.onWillSaveState,
            (e) => e.reason === WillSaveStateReason.SHUTDOWN
        );
        Event.once(onWillSaveStateBecauseOfShutdown)((_e) => {
            storageService.store(key, this._serialize(), StorageScope.WORKSPACE, StorageTarget.MACHINE);
        });
    }

    put(model: ITextModel, data: CodeLensModel): void {
        // create a copy of the model that is without command-ids
        // but with comand-labels
        const copyItems = data.lenses.map((item): CodeLens => {
            return {
                range: item.symbol.range,
                command: item.symbol.command && { id: '', title: item.symbol.command?.title }
            };
        });
        const copyModel = new CodeLensModel();
        copyModel.add({ lenses: copyItems }, this._fakeProvider);

        const item = new CacheItem(model.getLineCount(), copyModel);
        this._cache.set(model.uri.toString(), item);
    }

    get(model: ITextModel) {
        const item = this._cache.get(model.uri.toString());
        return item && item.lineCount === model.getLineCount() ? item.data : undefined;
    }

    delete(model: ITextModel): void {
        this._cache.delete(model.uri.toString());
    }

    // --- persistence

    private _serialize(): string {
        const data: Record<string, ISerializedCacheData> = {};
        for (const [key, value] of this._cache) {
            const lines = new Set<number>();
            for (const d of value.data.lenses) {
                lines.add(d.symbol.range.startLineNumber);
            }
            data[key] = { lineCount: value.lineCount, lines: [...lines.values()] };
        }
        return JSON.stringify(data);
    }

    private _deserialize(raw: string): void {
        try {
            const data: unknown = JSON.parse(raw);
            if (!data || typeof data !== 'object') {
                return;
            }
            for (const [key, value] of Object.entries(data)) {
                const element: unknown = value;
                if (
                    !element ||
                    typeof element !== 'object' ||
                    !('lineCount' in element) ||
                    typeof element.lineCount !== 'number' ||
                    !('lines' in element) ||
                    !isArrayOf(element.lines, isNumber)
                ) {
                    continue;
                }
                const lenses: CodeLens[] = [];
                for (const line of element.lines) {
                    lenses.push({ range: new Range(line, 1, line, 11) });
                }

                const model = new CodeLensModel();
                model.add({ lenses }, this._fakeProvider);
                this._cache.set(key, new CacheItem(element.lineCount, model));
            }
        } catch {
            // ignore...
        }
    }
}

registerSingleton(ICodeLensCache, CodeLensCache, InstantiationType.Delayed);
