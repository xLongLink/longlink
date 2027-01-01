/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { findNodeAtLocation, parseTree } from '@/vs/base/common/json.js';
import {
    applyEdits,
    createScanner,
    type Edit,
    format,
    type FormattingOptions,
    type JSONPath,
    modify,
    SyntaxKind
} from '@/vs/base/common/jsonc-parser.js';

export { applyEdits };

export function removeProperty(text: string, path: JSONPath, formattingOptions: FormattingOptions): Edit[] {
    const parent = findNodeAtLocation(parseTree(text), path.slice(0, -1));
    const children = parent?.children;
    if (!parent || !children?.length) {
        return [];
    }
    const key = path.at(-1);
    const index = typeof key === 'number' ? key : children.findIndex((child) => child.children?.[0]?.value === key);
    const target = children[index];
    if (!target) {
        return [];
    }

    // jsonc-parser 3.3.1 leaves a trailing comma in single-property objects
    // and can merge the last two values when deleting from compact arrays.
    const previous = children[index - 1];
    const next = children[index + 1];
    let offset = previous ? previous.offset + previous.length : parent.offset + 1;
    let end = target.offset + target.length;
    if (parent.type === 'array') {
        if (next) {
            offset = target.offset;
            end = next.offset;
        } else {
            end = parent.offset + parent.length - 1;
        }
    } else if (!previous) {
        const scanner = createScanner(text, true);
        scanner.setPosition(end);
        if (scanner.scan() === SyntaxKind.CommaToken) {
            end = next?.offset ?? scanner.getPosition();
        }
    }
    return withFormatting(text, { offset, length: end - offset, content: '' }, formattingOptions);
}

export function setProperty(
    text: string,
    path: JSONPath,
    value: unknown,
    formattingOptions: FormattingOptions,
    getInsertionIndex?: (properties: string[]) => number
): Edit[] {
    if (value === undefined) {
        return removeProperty(text, path, formattingOptions);
    }
    return modify(text, path, value, { formattingOptions, getInsertionIndex, isArrayInsertion: true });
}

export function withFormatting(text: string, edit: Edit, formattingOptions: FormattingOptions): Edit[] {
    const newText = applyEdits(text, [edit]);
    let begin = edit.offset;
    let end = edit.offset + edit.content.length;
    if (edit.length === 0 || edit.content.length === 0) {
        while (begin > 0 && !'\r\n'.includes(newText[begin - 1])) {
            begin--;
        }
        while (end < newText.length && !'\r\n'.includes(newText[end])) {
            end++;
        }
    }
    const edits = format(newText, { offset: begin, length: end - begin }, formattingOptions);
    for (let i = edits.length - 1; i >= 0; i--) {
        const curr = edits[i];
        begin = Math.min(begin, curr.offset);
        end = Math.max(end, curr.offset + curr.length) + curr.content.length - curr.length;
    }
    const formatted = applyEdits(newText, edits);
    return [
        {
            offset: begin,
            length: text.length - (formatted.length - end) - begin,
            content: formatted.substring(begin, end)
        }
    ];
}
