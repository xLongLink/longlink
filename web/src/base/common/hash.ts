/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { encodeHex, VSBuffer } from '@/base/common/buffer.js';
import { stringHash } from '@/base/common/monacoCore.js';

export { ARRAY_HASH_SEED, doHash, hash, numberHash, OBJECT_HASH_SEED, stringHash, StringSHA1 } from '@/base/common/monacoCore.js';

/** Precomputes the affine transform of {@link stringHash} for a fixed string and int32 accumulators. */
export class ConstantStringHash {
    private readonly multiplier: number;
    private readonly addend: number;

    constructor(value: string) {
        let multiplier = 31; // accounts for the seed step of `stringHash`
        for (let i = 0; i < value.length; i++) {
            multiplier = Math.imul(multiplier, 31);
        }

        this.multiplier = multiplier;
        this.addend = stringHash(value, 0);
    }

    /** Equivalent to `stringHash(value, hashVal)` for int32 `hashVal`. */
    apply(hashVal: number): number {
        return (Math.imul(hashVal, this.multiplier) + this.addend) | 0;
    }
}

/** Hashes the input as SHA-1, returning a hex-encoded string. */
export async function hashAsync(input: string | ArrayBufferView | VSBuffer): Promise<string> {
    const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input instanceof VSBuffer ? input.buffer : input;
    const digest = await crypto.subtle.digest('SHA-1', bytes as ArrayBufferView<ArrayBuffer>);
    return encodeHex(VSBuffer.wrap(new Uint8Array(digest)));
}
