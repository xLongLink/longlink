/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { posix, win32 } from '@/vs/base/common/monacoCore.js';
import { platform } from '@/vs/base/common/process.js';

export { posix, win32 };
export type { ParsedPath } from 'node:path';
export type IPath = typeof posix;

export const {
    normalize,
    isAbsolute,
    join,
    resolve,
    relative,
    dirname,
    basename,
    extname,
    format,
    parse,
    toNamespacedPath,
    sep,
    delimiter
} = platform === 'win32' ? win32 : posix;
