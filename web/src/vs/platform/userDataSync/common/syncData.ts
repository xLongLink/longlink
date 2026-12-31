/* SPDX-License-Identifier: MIT */
import { isObject, isString } from '@vswork/core/common/types.js';

export function isSyncObject(value: unknown): value is Record<string, unknown> {
    return isObject(value);
}

export function isDictionaryOf<T>(value: unknown, check: (entry: unknown) => entry is T): value is Record<string, T> {
    return isSyncObject(value) && Object.values(value).every(check);
}

export function parseStringDictionary(content: string): Record<string, string> {
    const data: unknown = JSON.parse(content);
    if (!isDictionaryOf(data, isString)) throw new Error('Invalid sync content');
    return data;
}
