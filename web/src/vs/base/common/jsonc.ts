/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { parse as parseJson, type ParseError } from '@/vs/base/common/json.js';

// Also preserve single-quoted text in non-JSON input.
export function stripComments(content: string): string {
    return content.replace(
        /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|,(?=\s*[}\]])/g,
        (match) => (match.startsWith('/') || match === ',' ? '' : match)
    );
}

export function parse<T>(content: string): T {
    const errors: ParseError[] = [];
    const value = parseJson<T>(content, errors);
    if (errors.length) {
        throw new SyntaxError(`Invalid JSON at offset ${errors[0].offset}`);
    }
    return value;
}
