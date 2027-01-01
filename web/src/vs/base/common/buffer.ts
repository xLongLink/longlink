/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Lazy } from '@/vs/base/common/lazy.js';
import * as streams from '@/vs/base/common/stream.js';

interface NativeBuffer extends Uint8Array {
    readUInt8(offset: number): number;
}

interface NodeBuffer {
    allocUnsafe(size: number): Uint8Array;
    isBuffer(obj: unknown): obj is NativeBuffer;
    from(arrayBuffer: ArrayBufferLike, byteOffset?: number, length?: number): Uint8Array;
    from(data: string): Uint8Array;
    byteLength(string: string): number;
}

declare const Buffer: NodeBuffer;

const hasBuffer = typeof Buffer !== 'undefined';
const indexOfTable = new Lazy(() => new Uint8Array(256));

let textEncoder: {
    encode: (input: string) => Uint8Array;
    encodeInto?: (source: string, destination: Uint8Array) => { read: number; written: number };
} | null;
let textDecoder: { decode: (input: Uint8Array) => string } | null;

export class VSBuffer {
    /**
     * When running in a nodejs context, the backing store for the returned `VSBuffer` instance
     * might use a nodejs Buffer allocated from node's Buffer pool, which is not transferrable.
     */
    static alloc(byteLength: number): VSBuffer {
        if (hasBuffer) {
            return new VSBuffer(Buffer.allocUnsafe(byteLength));
        } else {
            return new VSBuffer(new Uint8Array(byteLength));
        }
    }

    /**
     * When running in a nodejs context, if `actual` is not a nodejs Buffer, the backing store for
     * the returned `VSBuffer` instance might use a nodejs Buffer allocated from node's Buffer pool,
     * which is not transferrable.
     */
    static wrap(actual: Uint8Array): VSBuffer {
        if (hasBuffer && !Buffer.isBuffer(actual)) {
            // https://nodejs.org/dist/latest-v10.x/docs/api/buffer.html#buffer_class_method_buffer_from_arraybuffer_byteoffset_length
            // Create a zero-copy Buffer wrapper around the ArrayBuffer pointed to by the Uint8Array
            actual = Buffer.from(actual.buffer, actual.byteOffset, actual.byteLength);
        }
        return new VSBuffer(actual);
    }

    /**
     * When running in a nodejs context, the backing store for the returned `VSBuffer` instance
     * might use a nodejs Buffer allocated from node's Buffer pool, which is not transferrable.
     */
    static fromString(source: string, options?: { dontUseNodeBuffer?: boolean }): VSBuffer {
        const dontUseNodeBuffer = options?.dontUseNodeBuffer || false;
        if (!dontUseNodeBuffer && hasBuffer) {
            return new VSBuffer(Buffer.from(source));
        } else {
            if (!textEncoder) {
                textEncoder = new TextEncoder();
            }
            if (source.length > 65536 && typeof textEncoder.encodeInto === 'function') {
                const dst = new Uint8Array(VSBuffer.byteLength(source));
                let offset = 0;
                let i = 0;
                while (i < source.length) {
                    let end = Math.min(i + 65536, source.length);
                    if (end < source.length) {
                        const last = source.charCodeAt(end - 1);
                        if (last >= 0xd800 && last <= 0xdbff) {
                            end--;
                        }
                    }
                    const { written } = textEncoder.encodeInto(source.slice(i, end), dst.subarray(offset));
                    offset += written;
                    i = end;
                }
                return new VSBuffer(offset === dst.byteLength ? dst : dst.subarray(0, offset));
            }
            return new VSBuffer(textEncoder.encode(source));
        }
    }

    /**
     * When running in a nodejs context, the backing store for the returned `VSBuffer` instance
     * might use a nodejs Buffer allocated from node's Buffer pool, which is not transferrable.
     */
    static fromByteArray(source: number[]): VSBuffer {
        const result = VSBuffer.alloc(source.length);
        for (let i = 0, len = source.length; i < len; i++) {
            result.buffer[i] = source[i];
        }
        return result;
    }

    /**
     * When running in a nodejs context, the backing store for the returned `VSBuffer` instance
     * might use a nodejs Buffer allocated from node's Buffer pool, which is not transferrable.
     */
    static concat(buffers: VSBuffer[], totalLength?: number): VSBuffer {
        if (typeof totalLength === 'undefined') {
            totalLength = 0;
            for (let i = 0, len = buffers.length; i < len; i++) {
                totalLength += buffers[i].byteLength;
            }
        }

        const ret = VSBuffer.alloc(totalLength);
        let offset = 0;
        for (let i = 0, len = buffers.length; i < len; i++) {
            const element = buffers[i];
            ret.set(element, offset);
            offset += element.byteLength;
        }

        return ret;
    }

    static isNativeBuffer(buffer: unknown): buffer is NativeBuffer {
        return hasBuffer && Buffer.isBuffer(buffer);
    }

    /**
     * Computes the UTF-8 byte length of `source` without allocating a backing buffer.
     */
    static byteLength(source: string): number {
        if (hasBuffer) {
            return Buffer.byteLength(source);
        }
        let bytes = 0;
        for (let i = 0, len = source.length; i < len; i++) {
            const code = source.charCodeAt(i);
            if (code < 0x80) {
                bytes += 1;
            } else if (code < 0x800) {
                bytes += 2;
            } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < len) {
                const next = source.charCodeAt(i + 1);
                if (next >= 0xdc00 && next <= 0xdfff) {
                    bytes += 4;
                    i++;
                } else {
                    bytes += 3;
                }
            } else {
                bytes += 3;
            }
        }
        return bytes;
    }

    readonly buffer: Uint8Array;
    readonly byteLength: number;

    private constructor(buffer: Uint8Array) {
        this.buffer = buffer;
        this.byteLength = this.buffer.byteLength;
    }

    /**
     * When running in a nodejs context, the backing store for the returned `VSBuffer` instance
     * might use a nodejs Buffer allocated from node's Buffer pool, which is not transferrable.
     */
    clone(): VSBuffer {
        const result = VSBuffer.alloc(this.byteLength);
        result.set(this);
        return result;
    }

    toString(): string {
        if (hasBuffer) {
            return this.buffer.toString();
        } else {
            if (!textDecoder) {
                textDecoder = new TextDecoder(undefined, { ignoreBOM: true });
            }
            return textDecoder.decode(this.buffer);
        }
    }

    slice(start?: number, end?: number): VSBuffer {
        // IMPORTANT: use subarray instead of slice because TypedArray#slice
        // creates shallow copy and NodeBuffer#slice doesn't. The use of subarray
        // ensures the same, performance, behaviour.
        return new VSBuffer(this.buffer.subarray(start, end));
    }

    set(array: VSBuffer, offset?: number): void;
    set(array: Uint8Array, offset?: number): void;
    set(array: ArrayBuffer, offset?: number): void;
    set(array: ArrayBufferView, offset?: number): void;
    set(array: VSBuffer | Uint8Array | ArrayBuffer | ArrayBufferView, offset?: number): void;
    set(array: VSBuffer | Uint8Array | ArrayBuffer | ArrayBufferView, offset?: number): void {
        if (array instanceof VSBuffer) {
            this.buffer.set(array.buffer, offset);
        } else if (array instanceof Uint8Array) {
            this.buffer.set(array, offset);
        } else if (array instanceof ArrayBuffer) {
            this.buffer.set(new Uint8Array(array), offset);
        } else if (ArrayBuffer.isView(array)) {
            this.buffer.set(new Uint8Array(array.buffer, array.byteOffset, array.byteLength), offset);
        } else {
            throw new Error(`Unknown argument 'array'`);
        }
    }

    readUInt32BE(offset: number): number {
        return readUInt32BE(this.buffer, offset);
    }

    writeUInt32BE(value: number, offset: number): void {
        writeUInt32BE(this.buffer, value, offset);
    }

    readUInt32LE(offset: number): number {
        return readUInt32LE(this.buffer, offset);
    }

    writeUInt32LE(value: number, offset: number): void {
        writeUInt32LE(this.buffer, value, offset);
    }

    readUInt8(offset: number): number {
        return readUInt8(this.buffer, offset);
    }

    writeUInt8(value: number, offset: number): void {
        writeUInt8(this.buffer, value, offset);
    }

    indexOf(subarray: VSBuffer | Uint8Array, offset = 0) {
        return binaryIndexOf(this.buffer, subarray instanceof VSBuffer ? subarray.buffer : subarray, offset);
    }

    equals(other: VSBuffer): boolean {
        if (this === other) {
            return true;
        }

        if (this.byteLength !== other.byteLength) {
            return false;
        }

        return this.buffer.every((value, index) => value === other.buffer[index]);
    }
}

/**
 * Like String.indexOf, but works on Uint8Arrays.
 * Uses the boyer-moore-horspool algorithm to be reasonably speedy.
 */
export function binaryIndexOf(haystack: Uint8Array, needle: Uint8Array, offset = 0): number {
    const needleLen = needle.byteLength;
    const haystackLen = haystack.byteLength;

    if (needleLen === 0) {
        return 0;
    }

    if (needleLen === 1) {
        return haystack.indexOf(needle[0], offset);
    }

    if (needleLen > haystackLen - offset) {
        return -1;
    }

    // find index of the subarray using boyer-moore-horspool algorithm
    const table = indexOfTable.value;
    table.fill(needle.length);
    for (let i = 0; i < needle.length; i++) {
        table[needle[i]] = needle.length - i - 1;
    }

    let i = offset + needle.length - 1;
    let j = i;
    let result = -1;
    while (i < haystackLen) {
        if (haystack[i] === needle[j]) {
            if (j === 0) {
                result = i;
                break;
            }

            i--;
            j--;
        } else {
            i += Math.max(needle.length - j, table[haystack[i]]);
            j = needle.length - 1;
        }
    }

    return result;
}

export function readUInt16LE(source: Uint8Array, offset: number): number {
    return ((source[offset + 0] << 0) >>> 0) | ((source[offset + 1] << 8) >>> 0);
}

export function writeUInt16LE(destination: Uint8Array, value: number, offset: number): void {
    destination[offset + 0] = value & 0b11111111;
    value = value >>> 8;
    destination[offset + 1] = value & 0b11111111;
}

export function readUInt32BE(source: Uint8Array, offset: number): number {
    return source[offset] * 2 ** 24 + source[offset + 1] * 2 ** 16 + source[offset + 2] * 2 ** 8 + source[offset + 3];
}

export function writeUInt32BE(destination: Uint8Array, value: number, offset: number): void {
    destination[offset + 3] = value;
    value = value >>> 8;
    destination[offset + 2] = value;
    value = value >>> 8;
    destination[offset + 1] = value;
    value = value >>> 8;
    destination[offset] = value;
}

export function readUInt32LE(source: Uint8Array, offset: number): number {
    return (
        ((source[offset + 0] << 0) >>> 0) |
        ((source[offset + 1] << 8) >>> 0) |
        ((source[offset + 2] << 16) >>> 0) |
        ((source[offset + 3] << 24) >>> 0)
    );
}

export function writeUInt32LE(destination: Uint8Array, value: number, offset: number): void {
    destination[offset + 0] = value & 0b11111111;
    value = value >>> 8;
    destination[offset + 1] = value & 0b11111111;
    value = value >>> 8;
    destination[offset + 2] = value & 0b11111111;
    value = value >>> 8;
    destination[offset + 3] = value & 0b11111111;
}

export function readUInt8(source: Uint8Array, offset: number): number {
    return source[offset];
}

export function writeUInt8(destination: Uint8Array, value: number, offset: number): void {
    destination[offset] = value;
}

export type VSBufferReadable = streams.Readable<VSBuffer>;

export type VSBufferReadableStream = streams.ReadableStream<VSBuffer>;

export type VSBufferWriteableStream = streams.WriteableStream<VSBuffer>;

export type VSBufferReadableBufferedStream = streams.ReadableBufferedStream<VSBuffer>;

export function readableToBuffer(readable: VSBufferReadable): VSBuffer {
    return streams.consumeReadable<VSBuffer>(readable, (chunks) =>
        chunks.length === 1 ? chunks[0] : VSBuffer.concat(chunks)
    );
}

export function bufferToReadable(buffer: VSBuffer): VSBufferReadable {
    return streams.toReadable<VSBuffer>(buffer);
}

export function streamToBuffer(stream: streams.ReadableStream<VSBuffer>): Promise<VSBuffer> {
    return streams.consumeStream<VSBuffer>(stream, (chunks) =>
        chunks.length === 1 ? chunks[0] : VSBuffer.concat(chunks)
    );
}

export async function bufferedStreamToBuffer(
    bufferedStream: streams.ReadableBufferedStream<VSBuffer>
): Promise<VSBuffer> {
    if (bufferedStream.ended) {
        return VSBuffer.concat(bufferedStream.buffer);
    }

    return VSBuffer.concat([
        // Include already read chunks...
        ...bufferedStream.buffer,

        // ...and all additional chunks
        await streamToBuffer(bufferedStream.stream)
    ]);
}

export function bufferToStream(buffer: VSBuffer): streams.ReadableStream<VSBuffer> {
    return streams.toStream<VSBuffer>(buffer, (chunks) => VSBuffer.concat(chunks));
}

export function streamToBufferReadableStream(
    stream: streams.ReadableStreamEvents<Uint8Array | string>
): streams.ReadableStream<VSBuffer> {
    return streams.transform<Uint8Array | string, VSBuffer>(
        stream,
        { data: (data) => (typeof data === 'string' ? VSBuffer.fromString(data) : VSBuffer.wrap(data)) },
        (chunks) => VSBuffer.concat(chunks)
    );
}

export function newWriteableBufferStream(options?: streams.WriteableStreamOptions): streams.WriteableStream<VSBuffer> {
    return streams.newWriteableStream<VSBuffer>((chunks) => VSBuffer.concat(chunks), options);
}

export function prefixedBufferReadable(prefix: VSBuffer, readable: VSBufferReadable): VSBufferReadable {
    return streams.prefixedReadable(prefix, readable, (chunks) => VSBuffer.concat(chunks));
}

export function prefixedBufferStream(prefix: VSBuffer, stream: VSBufferReadableStream): VSBufferReadableStream {
    return streams.prefixedStream(prefix, stream, (chunks) => VSBuffer.concat(chunks));
}

/** Decodes base64 to a uint8 array. URL-encoded and unpadded base64 is allowed. */
export function decodeBase64(encoded: string) {
    // Accept mixed alphabets up to the first padding character, but reject whitespace.
    const padding = encoded.indexOf('=');
    const data = padding < 0 ? encoded : encoded.slice(0, padding);
    const invalid = /[^A-Za-z0-9+/_-]/.exec(data);
    if (invalid) {
        throw new SyntaxError(`Unexpected base64 character ${invalid[0]}`);
    }
    const complete = data.length % 4 === 1 ? data.slice(0, -1) : data;
    return VSBuffer.wrap(Uint8Array.fromBase64(complete.replaceAll('-', '+').replaceAll('_', '/')));
}

/** Encodes a buffer to a base64 string. */
export function encodeBase64({ buffer }: VSBuffer, padded = true, urlSafe = false) {
    return buffer.toBase64({ alphabet: urlSafe ? 'base64url' : 'base64', omitPadding: !padded });
}

export function encodeHex({ buffer }: VSBuffer): string {
    return buffer.toHex();
}

export function decodeHex(hex: string): VSBuffer {
    return VSBuffer.wrap(Uint8Array.fromHex(hex));
}
