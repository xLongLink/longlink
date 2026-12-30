/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as array from './arrays';

export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
}

export function equals(one: unknown, other: unknown): boolean {
    if (one === other) {
        return true;
    }
    if (!isRecord(one) || !isRecord(other)) {
        return false;
    }
    if (Array.isArray(one) !== Array.isArray(other)) {
        return false;
    }

    if (Array.isArray(one) && Array.isArray(other)) {
        return array.equals(one, other, equals);
    } else {
        const oneKeys: string[] = [];
        for (const key in one) {
            oneKeys.push(key);
        }
        oneKeys.sort();
        const otherKeys: string[] = [];
        for (const key in other) {
            otherKeys.push(key);
        }
        otherKeys.sort();
        if (!array.equals(oneKeys, otherKeys)) {
            return false;
        }
        return oneKeys.every((key) => equals(one[key], other[key]));
    }
}
