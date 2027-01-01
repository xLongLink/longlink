/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '@/vs/base/common/buffer.js';
import { MarshalledObject } from '@/vs/base/common/marshalling.js';
import { MarshalledId } from '@/vs/base/common/marshallingIds.js';
import { URI, UriComponents } from '@/vs/base/common/uri.js';

export interface IURITransformer {
    transformIncoming(uri: UriComponents): UriComponents;
    transformOutgoing(uri: UriComponents): UriComponents;
    transformOutgoingURI(uri: URI): URI;
    transformOutgoingScheme(scheme: string): string;
}

export interface UriParts {
    scheme: string;
    authority?: string;
    path?: string;
    query?: string;
    fragment?: string;
}

export interface IRawURITransformer {
    transformIncoming(uri: UriParts): UriParts;
    transformOutgoing(uri: UriParts): UriParts;
    transformOutgoingScheme(scheme: string): string;
}

function toJSON(uri: URI): UriComponents {
    return uri.toJSON();
}

export class URITransformer implements IURITransformer {
    private readonly _uriTransformer: IRawURITransformer;

    constructor(uriTransformer: IRawURITransformer) {
        this._uriTransformer = uriTransformer;
    }

    public transformIncoming(uri: UriComponents): UriComponents {
        const result = this._uriTransformer.transformIncoming(uri);
        return result === uri ? uri : toJSON(URI.from(result));
    }

    public transformOutgoing(uri: UriComponents): UriComponents {
        const result = this._uriTransformer.transformOutgoing(uri);
        return result === uri ? uri : toJSON(URI.from(result));
    }

    public transformOutgoingURI(uri: URI): URI {
        const result = this._uriTransformer.transformOutgoing(uri);
        return result === uri ? uri : URI.from(result);
    }

    public transformOutgoingScheme(scheme: string): string {
        return this._uriTransformer.transformOutgoingScheme(scheme);
    }
}

export const DefaultURITransformer: IURITransformer = new (class {
    transformIncoming(uri: UriComponents) {
        return uri;
    }

    transformOutgoing(uri: UriComponents): UriComponents {
        return uri;
    }

    transformOutgoingURI(uri: URI): URI {
        return uri;
    }

    transformOutgoingScheme(scheme: string): string {
        return scheme;
    }
})();

function _transformOutgoingURIs(obj: unknown, transformer: IURITransformer, depth: number): UriComponents | null {
    if (!obj || depth > 200) {
        return null;
    }

    if (typeof obj === 'object') {
        if (obj instanceof URI) {
            return transformer.transformOutgoing(obj);
        }

        const record = obj as Record<string, unknown>;
        for (const key in obj) {
            if (Object.hasOwnProperty.call(obj, key)) {
                const r = _transformOutgoingURIs(record[key], transformer, depth + 1);
                if (r !== null) {
                    record[key] = r;
                }
            }
        }
    }

    return null;
}

export function transformOutgoingURIs<T>(obj: T, transformer: IURITransformer): T {
    const result = _transformOutgoingURIs(obj, transformer, 0);
    if (result === null) {
        // no change
        return obj;
    }
    return result as T;
}

function _transformIncomingURIs(
    obj: unknown,
    transformer: IURITransformer,
    revive: boolean,
    depth: number
): UriComponents | null {
    if (!obj || depth > 200) {
        return null;
    }

    if (typeof obj === 'object') {
        if ((<MarshalledObject>obj).$mid === MarshalledId.Uri) {
            const incoming = transformer.transformIncoming(obj as UriComponents);
            return revive ? URI.revive(incoming) : incoming;
        }

        if (obj instanceof VSBuffer) {
            return null;
        }

        const record = obj as Record<string, unknown>;
        for (const key in obj) {
            if (Object.hasOwnProperty.call(obj, key)) {
                const r = _transformIncomingURIs(record[key], transformer, revive, depth + 1);
                if (r !== null) {
                    record[key] = r;
                }
            }
        }
    }

    return null;
}

export function transformIncomingURIs<T>(obj: T, transformer: IURITransformer): T {
    const result = _transformIncomingURIs(obj, transformer, false, 0);
    if (result === null) {
        // no change
        return obj;
    }
    return result as T;
}

export function transformAndReviveIncomingURIs<T>(obj: T, transformer: IURITransformer): T {
    const result = _transformIncomingURIs(obj, transformer, true, 0);
    if (result === null) {
        // no change
        return obj;
    }
    return result as T;
}
