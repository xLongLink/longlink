/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';

export const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf]);

/** Keeps build I/O comfortably below the Windows CRT's 8192 file-handle limit. */
export const MAX_CONCURRENT_FILE_OPERATIONS = 256;

export async function copyFile(srcPath: string, destPath: string): Promise<void> {
    await fs.promises.mkdir(path.dirname(destPath), { recursive: true });

    await fs.promises.copyFile(srcPath, destPath);
}

export async function mapWithConcurrency<T, R>(
    items: readonly T[],
    concurrency: number,
    task: (item: T, index: number) => Promise<R>
): Promise<R[]> {
    if (!Number.isInteger(concurrency) || concurrency < 1) {
        throw new RangeError('Concurrency must be a positive integer.');
    }

    const results = new Array<R>(items.length);
    let nextIndex = 0;
    let firstError: { value: unknown } | undefined;

    async function worker(): Promise<void> {
        while (!firstError && nextIndex < items.length) {
            const index = nextIndex++;
            try {
                results[index] = await task(items[index], index);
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

    return results;
}
