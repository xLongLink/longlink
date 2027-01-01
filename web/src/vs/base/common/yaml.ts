/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '@/vs/nls.js';
import { isMap, isScalar, isSeq, type ParsedNode, parseDocument } from '@/vs/base/common/yaml-parser.js';

export function parse(input: string, errors: YamlParseError[] = [], options: ParseOptions = {}): YamlNode | undefined {
    // Keep scalars as strings and never resolve aliases or construct tagged objects.
    const settings = {
        schema: 'failsafe',
        resolveKnownTags: false,
        uniqueKeys: !options.allowDuplicateKeys,
        prettyErrors: false
    };
    let document = parseDocument(input, settings);
    // Recover unindented continuations in flow lists and quoted text without moving offsets.
    if (document.errors.some((e) => e.code === 'BAD_INDENT' || e.code === 'MISSING_CHAR')) {
        const joined = input.replace(/"(?:[^"\\]|\\.)*"|'[^']*'|\[[^[\]]*\]/g, (part) => part.replace(/[\r\n]/g, ' '));
        if (joined !== input) {
            const recovered = parseDocument(joined, settings);
            if (recovered.errors.length < document.errors.length) {
                document = recovered;
            }
        }
    }
    const inlineValues = new Set<number>();
    const globEnds = new Map<number, number>();
    for (const error of document.errors) {
        const [startOffset, endOffset] = error.pos;
        // A comma-separated glob such as *.ts,*.js is plain text in editor headers.
        if (
            error.code === 'UNEXPECTED_TOKEN' &&
            input[startOffset] === ',' &&
            /(?:^|:\s+)\*[^,\s]*$/.test(input.slice(input.lastIndexOf('\n', startOffset) + 1, startOffset))
        ) {
            globEnds.set(startOffset, endOffset);
            continue;
        }
        if (
            error.code === 'MULTIPLE_DOCS' ||
            (error.code === 'UNEXPECTED_TOKEN' &&
                isScalar(document.contents) &&
                startOffset >= document.contents.range[1])
        ) {
            continue;
        }
        if (error.code === 'BAD_DQ_ESCAPE' && /^\\U[0-9a-f]{8}/i.test(input.slice(startOffset))) {
            errors.push({ message: error.message, startOffset, endOffset, code: 'invalid-escape' });
            return undefined;
        }
        if (error.code === 'BLOCK_AS_IMPLICIT_KEY') {
            inlineValues.add(startOffset);
            continue;
        }
        const code =
            error.code === 'DUPLICATE_KEY'
                ? 'duplicate-key'
                : error.code === 'MULTILINE_IMPLICIT_KEY'
                  ? 'unexpected-indentation'
                  : error.code.toLowerCase().replaceAll('_', '-');
        errors.push({ message: error.message, startOffset, endOffset, code });
    }

    function convert(node: ParsedNode): YamlNode {
        const [startOffset, endOffset] = node.range;
        if (isSeq(node)) {
            const items = node.items.map(convert);
            const lineStart = input.lastIndexOf('\n', startOffset - 1) + 1;
            return {
                type: 'sequence',
                items,
                style: node.flow ? 'flow' : 'block',
                startOffset: !node.flow && !input.slice(lineStart, startOffset).trim() ? lineStart : startOffset,
                endOffset: node.flow ? endOffset : (items.at(-1)?.endOffset ?? endOffset)
            };
        }
        if (isMap(node)) {
            const properties: YamlMapNode['properties'] = [];
            for (const pair of node.items) {
                let key = convert(pair.key);
                if (key.type !== 'scalar') {
                    errors.push({
                        message: localize('scalarKey', 'Expected a scalar key'),
                        startOffset: key.startOffset,
                        endOffset: key.endOffset,
                        code: 'expected-key'
                    });
                    continue;
                }
                if (key.format === 'none' && key.rawValue.includes('\n')) {
                    const last = key.rawValue.slice(key.rawValue.lastIndexOf('\n') + 1).trimStart();
                    key = plainScalar(key.endOffset - last.length, key.endOffset);
                }
                // The editor accepts colon-space inside unquoted text, e.g. "title: Note: example".
                if (pair.value && inlineValues.has(pair.value.range[0])) {
                    const [start, end] = pair.value.range;
                    const lineEnd = input.indexOf('\n', start);
                    const value = plainScalar(start, lineEnd === -1 ? end : Math.min(end, lineEnd));
                    properties.push({ key, value });
                    if (lineEnd >= 0 && lineEnd < end && isMap(pair.value)) {
                        const nested = convert(pair.value);
                        if (nested.type === 'map') {
                            properties.push(...nested.properties.filter((p) => p.key.startOffset > lineEnd));
                        }
                    }
                    continue;
                }
                const value = pair.value ? convert(pair.value) : emptyScalar(key.endOffset);
                properties.push({ key, value });
            }
            return {
                type: 'map',
                properties,
                style: node.flow ? 'flow' : 'block',
                startOffset,
                endOffset: node.flow ? endOffset : (properties.at(-1)?.value.endOffset ?? endOffset)
            };
        }
        if (startOffset === endOffset) {
            return emptyScalar(startOffset);
        }
        if (!isScalar(node)) {
            return plainScalar(startOffset, globEnds.get(endOffset) ?? endOffset);
        }
        const rawValue = input.slice(startOffset, endOffset);
        const format = node.type ? scalarFormats[node.type] : 'none';
        const unclosed =
            (format === 'double' || format === 'single') && (rawValue.length === 1 || !rawValue.endsWith(rawValue[0]));
        const value = unclosed ? rawValue.slice(1) : String(node.value);
        return { type: 'scalar', value, rawValue, format, startOffset, endOffset };
    }

    function plainScalar(startOffset: number, end: number): YamlScalarNode {
        const value = input.slice(startOffset, end).trimEnd();
        return {
            type: 'scalar',
            value,
            rawValue: value,
            format: 'none',
            startOffset,
            endOffset: startOffset + value.length
        };
    }

    function emptyScalar(offset: number): YamlScalarNode {
        errors.push({
            message: localize('missingValue', 'Missing value'),
            startOffset: offset,
            endOffset: offset,
            code: 'missing-value'
        });
        return { type: 'scalar', value: '', rawValue: '', format: 'none', startOffset: offset, endOffset: offset };
    }

    const root = document.contents;
    return root && root.range[0] !== root.range[1] ? convert(root) : undefined;
}

const scalarFormats = {
    PLAIN: 'none',
    QUOTE_DOUBLE: 'double',
    QUOTE_SINGLE: 'single',
    BLOCK_LITERAL: 'literal',
    BLOCK_FOLDED: 'folded'
} as const;

export function parseFrontMatter(
    input: string,
    errors: YamlParseError[] = [],
    options: ParseOptions = {}
): MarkdownNode {
    const delimiter = /^---[ \t]*(?:#.*)?(?:\r?\n|$)/gm;
    const opening = delimiter.exec(input);
    if (opening?.index !== 0) {
        return new MarkdownNode(undefined, input);
    }
    const closing = delimiter.exec(input);
    if (!closing) {
        return new MarkdownNode(undefined, input);
    }
    const header = parse(input.slice(0, closing.index), errors, options);
    return new MarkdownNode(header, input.slice(delimiter.lastIndex));
}

export class MarkdownNode {
    constructor(
        public readonly header: YamlNode | undefined,
        public readonly body: string
    ) {}

    getStringValue(name: string): string | undefined {
        if (this.header && this.header.type === 'map') {
            const property = this.header.properties.find((p) => p.key.value === name);
            if (property && property.value.type === 'scalar') {
                return property.value.value;
            }
        }
        return undefined;
    }

    getStringArrayValue(name: string): string[] | undefined {
        if (this.header && this.header.type === 'map') {
            const property = this.header.properties.find((p) => p.key.value === name);
            if (property && property.value.type === 'sequence') {
                return property.value.items.filter((item) => item.type === 'scalar').map((item) => item.value);
            } else if (property && property.value.type === 'scalar') {
                if (property.value.format === 'none') {
                    return parseCommaSeparatedList(property.value.value, 0).map((item) => item.value);
                } else {
                    return [property.value.value];
                }
            }
        }
        return undefined;
    }

    getBooleanValue(name: string): boolean | undefined {
        const value = this.getStringValue(name);
        if (value === 'true') {
            return true;
        } else if (value === 'false') {
            return false;
        }
        return undefined;
    }
}

export function parseCommaSeparatedList(value: string, offset: number = 0): YamlScalarNode[] {
    const parsed = parse(`[${value}]`);
    // Account for the opening bracket in the synthetic flow sequence.
    const shift = offset - 1;
    const items: YamlScalarNode[] = [];
    if (parsed && parsed.type === 'sequence') {
        for (const item of parsed.items) {
            if (item.type === 'scalar') {
                items.push({ ...item, startOffset: item.startOffset + shift, endOffset: item.endOffset + shift });
            }
        }
    } else {
        items.push({
            type: 'scalar',
            value,
            rawValue: value,
            startOffset: offset,
            endOffset: value.length + offset,
            format: 'none'
        });
    }
    return items;
}

export interface YamlScalarNode {
    readonly type: 'scalar';
    readonly value: string;
    readonly rawValue: string;
    readonly startOffset: number;
    readonly endOffset: number;
    readonly format: 'single' | 'double' | 'none' | 'literal' | 'folded';
}

export interface YamlMapNode {
    readonly type: 'map';
    readonly properties: { key: YamlScalarNode; value: YamlNode }[];
    readonly style: 'block' | 'flow';
    readonly startOffset: number;
    readonly endOffset: number;
}

export interface YamlSequenceNode {
    readonly type: 'sequence';
    readonly items: YamlNode[];
    readonly style: 'block' | 'flow';
    readonly startOffset: number;
    readonly endOffset: number;
}

export type YamlNode = YamlSequenceNode | YamlMapNode | YamlScalarNode;

export interface YamlParseError {
    readonly message: string;
    readonly startOffset: number;
    readonly endOffset: number;
    readonly code: string;
}

export interface ParseOptions {
    readonly allowDuplicateKeys?: boolean;
}
