/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { JSONPath } from '@vswork/core/common/json.js';
import { applyEdits, setProperty } from '@vswork/core/common/jsonEdit.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { autorun, IObservable } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import { IMultiDiffEditorLayoutDebugState } from '@vswork/editor/browser/widget/multiDiffEditor/multiDiffEditorWidgetImpl.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { IModelService } from '@vswork/editor/common/services/model.js';

type JsonValue = null | boolean | number | string | readonly JsonValue[] | object;

export type JsonPatchOperation =
    | { readonly op: 'add' | 'replace'; readonly path: string; readonly value: JsonValue }
    | { readonly op: 'remove'; readonly path: string };

export type JsonPatch = readonly (JsonPatchOperation | JsonPatch)[];

export interface IMultiDiffEditorLayoutDebugStateProvider {
    getLayoutDebugState(): IObservable<IMultiDiffEditorLayoutDebugState>;
}

export function isMultiDiffEditorLayoutDebugStateProvider(
    candidate: object | undefined
): candidate is IMultiDiffEditorLayoutDebugStateProvider {
    return !!candidate && 'getLayoutDebugState' in candidate && typeof candidate.getLayoutDebugState === 'function';
}

export function createMultiDiffEditorLayoutDebugModel(
    state: IObservable<IMultiDiffEditorLayoutDebugState>,
    modelService: IModelService,
    languageService: ILanguageService
): ITextModel {
    let previousState = state.get();
    const id = generateUuid();
    const logModel = modelService.createModel(
        `${JSON.stringify({ timestamp: Date.now(), set: previousState })}\n`,
        languageService.createById('jsonl'),
        URI.from({ scheme: Schemas.inMemory, path: `/multi-diff-editor-layout-${id}.jsonl` })
    );
    const store = new DisposableStore();
    store.add(logModel.onWillDispose(() => store.dispose()));
    store.add(
        autorun((reader) => {
            const nextState = state.read(reader);
            const operations = createJsonPatch(previousState, nextState);
            if (!logModel.isDisposed() && operations.length > 0) {
                appendJsonLines(logModel, [{ timestamp: Date.now(), patch: operations }]);
            }
            previousState = nextState;
        })
    );
    return logModel;
}

export function createJsonPatch(previous: JsonValue, next: JsonValue, path: JSONPath = []): JsonPatch {
    if (Object.is(previous, next)) {
        return [];
    }
    if (isJsonArray(previous) && isJsonArray(next)) {
        if (previous.length !== next.length) {
            return [{ op: 'replace', path: toJsonPointer(path), value: next }];
        }
        const operations: JsonPatchOperation[] = [];
        for (let index = 0; index < previous.length; index++) {
            appendJsonPatchOperations(operations, createJsonPatch(previous[index], next[index], [...path, index]));
        }
        return operations;
    }
    if (isJsonObject(previous) && isJsonObject(next)) {
        const operations: JsonPatchOperation[] = [];
        for (const key of Object.keys(previous)) {
            if (previous[key] !== undefined && next[key] === undefined) {
                operations.push({ op: 'remove', path: toJsonPointer([...path, key]) });
            }
        }
        for (const [key, value] of Object.entries(next)) {
            if (value === undefined) {
                continue;
            }
            const previousValue = previous[key];
            if (previousValue === undefined) {
                operations.push({ op: 'add', path: toJsonPointer([...path, key]), value });
            } else {
                appendJsonPatchOperations(operations, createJsonPatch(previousValue, value, [...path, key]));
            }
        }
        return operations;
    }
    return [{ op: 'replace', path: toJsonPointer(path), value: next }];
}

export function applyJsonPatchToText(text: string, patch: JsonPatch): string {
    forEachJsonPatchOperation(patch, (operation) => {
        text = applyEdits(
            text,
            setProperty(
                text,
                fromJsonPointer(operation.path, text),
                operation.op === 'remove' ? undefined : operation.value,
                { insertSpaces: false, tabSize: 4, eol: '\n' }
            )
        );
    });
    return text;
}

function appendJsonPatchOperations(target: JsonPatchOperation[], patch: JsonPatch): void {
    forEachJsonPatchOperation(patch, (operation) => target.push(operation));
}

function forEachJsonPatchOperation(patch: JsonPatch, callback: (operation: JsonPatchOperation) => void): void {
    for (const entry of patch) {
        if (isJsonPatch(entry)) {
            forEachJsonPatchOperation(entry, callback);
        } else {
            callback(entry);
        }
    }
}

function isJsonPatch(value: JsonPatchOperation | JsonPatch): value is JsonPatch {
    return isJsonArray(value);
}

function appendJsonLines(model: ITextModel, values: readonly JsonValue[]): void {
    const end = model.getPositionAt(model.getValueLength());
    model.applyEdits([
        {
            range: {
                startLineNumber: end.lineNumber,
                startColumn: end.column,
                endLineNumber: end.lineNumber,
                endColumn: end.column
            },
            text: values.map((value) => `${JSON.stringify(value)}\n`).join('')
        }
    ]);
}

function isJsonArray(value: JsonValue): value is JsonValue[] {
    return Array.isArray(value);
}
function isJsonObject(value: JsonValue): value is { readonly [key: string]: JsonValue | undefined } {
    return typeof value === 'object' && value !== null && !isJsonArray(value);
}

function toJsonPointer(path: JSONPath): string {
    return path.map((segment) => `/${String(segment).replaceAll('~', '~0').replaceAll('/', '~1')}`).join('');
}

function fromJsonPointer(pointer: string, text: string): JSONPath {
    if (pointer === '') {
        return [];
    }
    const result: JSONPath = [];
    let value = JSON.parse(text) as JsonValue;
    for (const encodedSegment of pointer.slice(1).split('/')) {
        const segment = encodedSegment.replaceAll('~1', '/').replaceAll('~0', '~');
        if (isJsonArray(value)) {
            const index = Number(segment);
            result.push(index);
            value = value[index];
        } else {
            result.push(segment);
            value = isJsonObject(value) ? (value[segment] ?? null) : null;
        }
    }
    return result;
}
