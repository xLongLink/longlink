/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Transform, type TransformCallback } from 'node:stream';

import { type BuildFile as File } from './buildFiles.ts';

export type ThroughStream = Transform;

export function through<T = File>(
    write: (this: Transform, item: T) => void,
    flush?: (this: Transform, done: TransformCallback) => void
) {
    return new Transform({
        objectMode: true,
        transform(item: T, _encoding, done) {
            try {
                write.call(this, item);
                done();
            } catch (error) {
                done(error instanceof Error ? error : new Error(String(error)));
            }
        },
        flush
    });
}

export function mapStreamSync<I, O>(map: (item: I) => O): Transform {
    return through<I>(function (item) {
        const value = map(item);
        if (value !== undefined) this.push(value);
    });
}
