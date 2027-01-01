/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '@/vs/base/common/buffer.js';
import { MarshalledId } from '@/vs/base/common/marshallingIds.js';
import { isUriComponents, URI, UriComponents } from '@/vs/base/common/uri.js';

export function stringify(obj: unknown): string {
    return JSON.stringify(obj, replacer);
}

export function parse<T = unknown>(text: string): T;
export function parse(text: string): unknown {
    const data: unknown = JSON.parse(text);
    return revive(data);
}

export function parseCommandArguments(query: string): unknown[] {
    if (!query) return [];
    let value: unknown;
    try {
        value = parse(decodeURIComponent(query));
    } catch {
        try {
            value = parse(query);
        } catch {
            return [];
        }
    }
    return Array.isArray(value) ? value : [value];
}

export interface MarshalledObject {
    $mid: MarshalledId;
}

function replacer(_key: string, value: unknown): unknown {
    // URI is done via toJSON-member
    if (value instanceof RegExp) {
        return { $mid: MarshalledId.Regexp, source: value.source, flags: value.flags };
    }
    return value;
}

type Deserialize<T> = T extends UriComponents ? URI : T extends VSBuffer ? VSBuffer : T extends object ? Revived<T> : T;

export type Revived<T> = { [K in keyof T]: Deserialize<T[K]> };

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
}

export function revive<T = unknown>(obj: unknown, depth?: number): Revived<T>;
export function revive(obj: unknown, depth = 0): unknown {
    if (!obj || depth > 200) {
        return obj;
    }

    if (isRecord(obj)) {
        switch (obj.$mid) {
            case MarshalledId.Uri:
                if (isUriComponents(obj)) return URI.revive(obj);
                break;
            case MarshalledId.Regexp:
                if (typeof obj.source === 'string' && (typeof obj.flags === 'string' || obj.flags === undefined)) {
                    return new RegExp(obj.source, obj.flags);
                }
                break;
            case MarshalledId.Date:
                if (typeof obj.source === 'string' || typeof obj.source === 'number') return new Date(obj.source);
                break;
        }

        if (obj instanceof VSBuffer || obj instanceof Uint8Array) {
            return obj;
        }

        if (Array.isArray(obj)) {
            const items: unknown[] = obj;
            for (let i = 0; i < items.length; ++i) {
                items[i] = revive(items[i], depth + 1);
            }
        } else {
            // walk object
            for (const key in obj) {
                if (Object.hasOwnProperty.call(obj, key)) {
                    obj[key] = revive(obj[key], depth + 1);
                }
            }
        }
    }

    return obj;
}
