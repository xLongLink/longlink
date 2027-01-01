/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as jsonc from '@/vs/base/common/jsonc-parser.js';

export { format, type Edit, type Range } from '@/vs/base/common/jsonc-parser.js';
export type FormattingOptions = Pick<jsonc.FormattingOptions, 'tabSize' | 'insertSpaces' | 'eol'>;

export function toFormattedString(obj: unknown, options: FormattingOptions) {
    const content = JSON.stringify(obj, undefined, options.insertSpaces ? options.tabSize || 4 : '\t');
    return options.eol === undefined ? content : content.replace(/\r\n|\r|\n/g, options.eol);
}

export function getEOL(options: FormattingOptions, text: string): string {
    return /\r\n|\r|\n/.exec(text)?.[0] ?? options.eol ?? '\n';
}
