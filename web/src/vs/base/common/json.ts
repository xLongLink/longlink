/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as jsonc from '@/vs/base/common/jsonc-parser.js';

export {
    createScanner,
    findNodeAtOffset,
    getLocation,
    getNodePath,
    getNodeValue,
    ParseErrorCode,
    ScanError,
    SyntaxKind,
    type JSONPath,
    type JSONScanner,
    type JSONVisitor,
    type Location,
    type Node,
    type NodeType,
    type ParseError,
    type ParseOptions,
    type Segment
} from '@/vs/base/common/jsonc-parser.js';

const defaults = { allowTrailingComma: true };

export function parseTree(text: string, errors?: jsonc.ParseError[], options: jsonc.ParseOptions = defaults) {
    return jsonc.parseTree(text, errors, options);
}

export function findNodeAtLocation(root: jsonc.Node | undefined, path: jsonc.JSONPath) {
    return root && jsonc.findNodeAtLocation(root, path);
}

export function visit(text: string, visitor: jsonc.JSONVisitor, options: jsonc.ParseOptions = defaults) {
    return jsonc.visit(text, visitor, options) as boolean;
}

export function setObjectProperty(obj: Record<string, unknown>, key: string, value: unknown): void {
    if (key === '__proto__') {
        Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
    } else {
        obj[key] = value;
    }
}

// Build ordinary objects without invoking the legacy __proto__ setter.
export function parse<T = unknown>(text: string, errors: jsonc.ParseError[] = [], options?: jsonc.ParseOptions): T {
    const root: unknown[] = [];
    const stack: (unknown[] | Record<string, unknown>)[] = [root];
    let key: string | undefined;

    function onValue(value: unknown) {
        const parent = stack[stack.length - 1];
        if (Array.isArray(parent)) {
            parent.push(value);
        } else if (key !== undefined) {
            setObjectProperty(parent, key, value);
        }
    }

    function begin(container: unknown[] | Record<string, unknown>) {
        onValue(container);
        stack.push(container);
        key = undefined;
    }

    visit(
        text,
        {
            onObjectBegin: () => begin({}),
            onObjectProperty: (name) => {
                key = name;
            },
            onObjectEnd: () => {
                stack.pop();
            },
            onArrayBegin: () => begin([]),
            onArrayEnd: () => {
                stack.pop();
            },
            onLiteralValue: onValue,
            onError: (error, offset, length) => {
                errors.push({ error, offset, length });
            }
        },
        options
    );
    return root[0] as T;
}

export function getNodeType(value: unknown): jsonc.NodeType {
    switch (typeof value) {
        case 'boolean':
            return 'boolean';
        case 'number':
            return 'number';
        case 'string':
            return 'string';
        case 'object':
            return value === null ? 'null' : Array.isArray(value) ? 'array' : 'object';
        default:
            return 'null';
    }
}
