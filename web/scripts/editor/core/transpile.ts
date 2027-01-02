/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';

export const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf]);

/** Keeps build I/O comfortably below the Windows CRT's 8192 file-handle limit. */
const MAX_CONCURRENT_FILE_OPERATIONS = 256;

export async function copyFile(srcPath: string, destPath: string): Promise<void> {
    await fs.promises.mkdir(path.dirname(destPath), { recursive: true });

    await fs.promises.copyFile(srcPath, destPath);
}

export async function forEachWithConcurrency<T>(
    items: readonly T[],
    task: (item: T) => Promise<void>,
    concurrency = MAX_CONCURRENT_FILE_OPERATIONS
): Promise<void> {
    if (!Number.isInteger(concurrency) || concurrency < 1) {
        throw new RangeError('Concurrency must be a positive integer.');
    }

    let nextIndex = 0;
    let firstError: { value: unknown } | undefined;

    async function worker(): Promise<void> {
        while (!firstError && nextIndex < items.length) {
            try {
                await task(items[nextIndex++]);
            } catch (error) {
                firstError ??= { value: error };
            }
        }
    }

    const workerCount = Math.min(concurrency, items.length);
    await Promise.all(Array.from({ length: workerCount }, worker));

    if (firstError) {
        throw firstError.value;
    }
}
