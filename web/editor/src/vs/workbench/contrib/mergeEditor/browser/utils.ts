/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ArrayQueue, CompareResult } from '@vswork/core/common/arrays.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { DisposableStore, IDisposable } from '@vswork/core/common/lifecycle.js';
import { autorunOpts, IObservable } from '@vswork/core/common/observable.js';
import { CodeEditorWidget } from '@vswork/editor/browser/widget/codeEditor/codeEditorWidget.js';
import { IModelDeltaDecoration } from '@vswork/editor/common/model.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';

export function setStyle(
    element: HTMLElement,
    style: { width?: number | string; height?: number | string; left?: number | string; top?: number | string }
): void {
    Object.entries(style).forEach(([key, value]) => {
        element.style.setProperty(key, toSize(value));
    });
}

function toSize(value: number | string): string {
    return typeof value === 'number' ? `${value}px` : value;
}

export function applyObservableDecorations(
    editor: CodeEditorWidget,
    decorations: IObservable<IModelDeltaDecoration[]>
): IDisposable {
    const d = new DisposableStore();
    let decorationIds: string[] = [];
    d.add(
        autorunOpts({ debugName: () => `Apply decorations from ${decorations.debugName}` }, (reader) => {
            const d = decorations.read(reader);
            editor.changeDecorations((a) => {
                decorationIds = a.deltaDecorations(decorationIds, d);
            });
        })
    );
    d.add({
        dispose: () => {
            editor.changeDecorations((a) => {
                decorationIds = a.deltaDecorations(decorationIds, []);
            });
        }
    });
    return d;
}

export function* leftJoin<TLeft, TRight>(
    left: Iterable<TLeft>,
    right: readonly TRight[],
    compare: (left: TLeft, right: TRight) => CompareResult
): IterableIterator<{ left: TLeft; rights: TRight[] }> {
    const rightQueue = new ArrayQueue(right);
    for (const leftElement of left) {
        rightQueue.takeWhile((rightElement) => CompareResult.isGreaterThan(compare(leftElement, rightElement)));
        const equals = rightQueue.takeWhile((rightElement) =>
            CompareResult.isNeitherLessOrGreaterThan(compare(leftElement, rightElement))
        );
        yield { left: leftElement, rights: equals || [] };
    }
}

export function* join<TLeft, TRight>(
    left: Iterable<TLeft>,
    right: readonly TRight[],
    compare: (left: TLeft, right: TRight) => CompareResult
): IterableIterator<{ left?: TLeft; rights: TRight[] }> {
    const rightQueue = new ArrayQueue(right);
    for (const leftElement of left) {
        const skipped = rightQueue.takeWhile((rightElement) =>
            CompareResult.isGreaterThan(compare(leftElement, rightElement))
        );
        if (skipped) {
            yield { rights: skipped };
        }
        const equals = rightQueue.takeWhile((rightElement) =>
            CompareResult.isNeitherLessOrGreaterThan(compare(leftElement, rightElement))
        );
        yield { left: leftElement, rights: equals || [] };
    }
}

export function elementAtOrUndefined<T>(arr: T[], index: number): T | undefined {
    return arr[index];
}

export function setFields<T extends object>(obj: T, fields: Partial<T>): T {
    return Object.assign(obj, fields);
}

export function deepMerge<T extends object>(source1: T, source2: Partial<T>): T {
    const result = { ...source1, ...source2 };
    for (const key in source2) {
        const first = source1[key];
        const second = source2[key];
        if (first && typeof first === 'object' && second && typeof second === 'object') {
            result[key] = deepMerge(first, second);
        }
    }
    return result;
}

export class PersistentStore<T> {
    private hasValue = false;
    private value: Readonly<T> | undefined = undefined;

    constructor(
        private readonly key: string,
        @IStorageService private readonly storageService: IStorageService
    ) {}

    public get(): Readonly<T> | undefined {
        if (!this.hasValue) {
            const value = this.storageService.get(this.key, StorageScope.PROFILE);
            if (value !== undefined) {
                try {
                    this.value = JSON.parse(value) as T;
                } catch (e) {
                    onUnexpectedError(e);
                }
            }
            this.hasValue = true;
        }

        return this.value;
    }

    public set(newValue: T | undefined): void {
        this.value = newValue;

        this.storageService.store(this.key, JSON.stringify(this.value), StorageScope.PROFILE, StorageTarget.USER);
    }
}
