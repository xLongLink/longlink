/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { RawSourceMap } from 'source-map';
import * as vlq from 'source-map/lib/base64-vlq.js';
import * as ts from 'typescript6';

/**
 * Converts native ES private fields (`#foo`) into regular JavaScript properties with short,
 * globally unique names (e.g., `$a`, `$b`). This achieves two goals:
 *
 * 1. **Performance**: Native private fields are slower than regular properties in V8.
 * 2. **Mangling**: Short replacement names reduce bundle size.
 *
 * ## Why not simply strip `#`?
 *
 * - **Inheritance collision**: If `class B extends A` and both declare `#x`, stripping `#`
 *   yields `x` on both - collision on child instances.
 * - **Public property shadowing**: `class Foo extends Error { static #name = ... }` - stripping
 *   `#` produces `name` which shadows `Error.name`.
 *
 * ## Strategy: Globally unique names with `$` prefix
 *
 * Each (class, privateFieldName) pair gets a unique name from a global counter: `$a`, `$b`, ...
 * This guarantees no inheritance collision and no shadowing of public properties.
 *
 * ## Why this is safe with syntax-only analysis
 *
 * Native `#` fields are **lexically scoped** to their declaring class body. Every declaration
 * and every usage site is syntactically inside the class body. A single AST walk is sufficient
 * to find all sites - no cross-file analysis or type checker needed.
 */

// Short name generator: $a, $b, ..., $z, $A, ..., $Z, $aa, $ab, ...
const CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

function generateShortName(index: number): string {
    let name = '';
    do {
        name = CHARS[index % CHARS.length] + name;
        index = Math.floor(index / CHARS.length) - 1;
    } while (index >= 0);
    return '$' + name;
}

interface Edit {
    start: number;
    end: number;
    newText: string;
}

// Private name → replacement name per class (identified by position in file)
type ClassScope = Map<string, string>;

export interface TextEdit {
    readonly start: number;
    readonly end: number;
    readonly newText: string;
}

export interface ConvertPrivateFieldsResult {
    readonly code: string;
    readonly classCount: number;
    readonly fieldCount: number;
    readonly editCount: number;
    readonly elapsed: number;
    /** Sorted edits applied to the original code, for source map adjustment. */
    readonly edits: readonly TextEdit[];
}

/**
 * Converts all native `#` private fields/methods in the given JavaScript source to regular
 * properties with short, globally unique names.
 *
 * @param code The JavaScript source code (typically a bundled output file).
 * @param filename Used for TypeScript parser diagnostics only.
 * @returns The transformed source code with `#` fields replaced, plus stats.
 */
export function convertPrivateFields(code: string, filename: string): ConvertPrivateFieldsResult {
    const t1 = Date.now();
    // Quick bail-out: if there are no `#` characters, nothing to do
    if (!code.includes('#')) {
        return { code, classCount: 0, fieldCount: 0, editCount: 0, elapsed: Date.now() - t1, edits: [] };
    }

    const sourceFile = ts.createSourceFile(filename, code, ts.ScriptTarget.ESNext, false, ts.ScriptKind.JS);

    // Global counter for unique name generation
    let nameCounter = 0;
    let fieldCount = 0;
    let classCount = 0;

    // Collect all edits
    const edits: Edit[] = [];

    // Class stack for resolving private names in nested classes.
    // When a PrivateIdentifier is encountered, we search from innermost to outermost
    // class scope - matching JS lexical resolution semantics.
    const classStack: ClassScope[] = [];

    visit(sourceFile);

    if (edits.length === 0) {
        return { code, classCount: 0, fieldCount: 0, editCount: 0, elapsed: Date.now() - t1, edits: [] };
    }

    // Apply edits using substring concatenation (O(N+K), not O(N*K) like char-array splice)
    edits.sort((a, b) => a.start - b.start);
    const parts: string[] = [];
    let lastEnd = 0;
    for (const edit of edits) {
        parts.push(code.substring(lastEnd, edit.start));
        parts.push(edit.newText);
        lastEnd = edit.end;
    }
    parts.push(code.substring(lastEnd));
    return {
        code: parts.join(''),
        classCount,
        fieldCount: fieldCount,
        editCount: edits.length,
        elapsed: Date.now() - t1,
        edits
    };

    // --- AST walking ---

    function visit(node: ts.Node): void {
        if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
            visitClass(node);
            return;
        }
        ts.forEachChild(node, visit);
    }

    function visitClass(node: ts.ClassDeclaration | ts.ClassExpression): void {
        // 1) Collect public member names so generated names don't collide
        const publicNames = new Set<string>();
        for (const member of node.members) {
            if (!member.name) {
                continue;
            }
            if (ts.isIdentifier(member.name) || ts.isStringLiteral(member.name)) {
                publicNames.add(member.name.text);
                continue;
            }
            if (ts.isComputedPropertyName(member.name) && ts.isStringLiteral(member.name.expression)) {
                publicNames.add(member.name.expression.text);
            }
        }

        // 2) Collect all private field/method/accessor declarations in THIS class,
        //    skipping generated names that collide with existing public members.
        const scope: ClassScope = new Map();
        for (const member of node.members) {
            if (member.name && ts.isPrivateIdentifier(member.name)) {
                const name = member.name.text;
                if (!scope.has(name)) {
                    let shortName: string;
                    do {
                        shortName = generateShortName(nameCounter++);
                    } while (publicNames.has(shortName));
                    scope.set(name, shortName);
                    fieldCount++;
                }
            }
        }

        if (scope.size > 0) {
            classCount++;
        }

        // 3) Walk heritage clauses BEFORE pushing this class's scope.
        //    The `extends` expression is evaluated in the enclosing lexical scope,
        //    so any private-field references there belong to an outer class.
        const walkInClass = createWalkInClass(node);
        for (const clause of node.heritageClauses ?? []) {
            ts.forEachChild(clause, walkInClass);
        }

        // 4) Now push the scope and walk the class members
        classStack.push(scope);
        for (const member of node.members) {
            ts.forEachChild(member, walkInClass);
        }
        classStack.pop();
    }

    function createWalkInClass(classNode: ts.ClassDeclaration | ts.ClassExpression) {
        return function walkInClass(child: ts.Node): void {
            // Nested class: process independently with its own scope
            if ((ts.isClassDeclaration(child) || ts.isClassExpression(child)) && child !== classNode) {
                visitClass(child);
                return;
            }

            // Handle `#field in expr` (ergonomic brand check) - needs string literal replacement
            if (
                ts.isBinaryExpression(child) &&
                child.operatorToken.kind === ts.SyntaxKind.InKeyword &&
                ts.isPrivateIdentifier(child.left)
            ) {
                const resolved = resolvePrivateName(child.left.text);
                if (resolved !== undefined) {
                    edits.push({
                        start: child.left.getStart(sourceFile),
                        end: child.left.getEnd(),
                        newText: `'${resolved}'`
                    });
                }
                // Still need to walk the right-hand side for any private field usages
                ts.forEachChild(child.right, walkInClass);
                return;
            }

            // Normal PrivateIdentifier usage (declaration, property access, method call)
            if (ts.isPrivateIdentifier(child)) {
                const resolved = resolvePrivateName(child.text);
                if (resolved !== undefined) {
                    const start = child.getStart(sourceFile);
                    edits.push({
                        start,
                        end: child.getEnd(),
                        // In minified code, `async#run()` has no space before `#`.
                        // The `#` naturally starts a new token, but `$` does not —
                        // `async$a` would fuse into one identifier. Insert a space
                        // when the preceding character is an identifier character.
                        newText: start > 0 && isIdentifierChar(code.charCodeAt(start - 1)) ? ' ' + resolved : resolved
                    });
                }
                return;
            }

            ts.forEachChild(child, walkInClass);
        };
    }

    function resolvePrivateName(name: string): string | undefined {
        // Walk from innermost to outermost class scope (matches JS lexical resolution)
        for (let i = classStack.length - 1; i >= 0; i--) {
            const resolved = classStack[i].get(name);
            if (resolved !== undefined) {
                return resolved;
            }
        }
        return undefined;
    }
}

function isIdentifierChar(ch: number): boolean {
    // a-z, A-Z, 0-9, _, $
    return (ch >= 97 && ch <= 122) || (ch >= 65 && ch <= 90) || (ch >= 48 && ch <= 57) || ch === 95 || ch === 36;
}

/**
 * Adjusts a source map to account for text edits applied to the generated JS.
 *
 * Each edit replaced a span `[start, end)` in the original generated JS with `newText`.
 * This shifts all subsequent columns on the same line. The source map's generated
 * columns are updated so they still point to the correct original positions.
 *
 * @param sourceMapJson The parsed source map JSON object.
 * @param originalCode The original generated JS (before edits were applied).
 * @param edits The sorted edits that were applied.
 * @returns A new source map JSON object with adjusted generated columns.
 */
export function adjustSourceMap(
    sourceMapJson: RawSourceMap,
    originalCode: string,
    edits: readonly TextEdit[]
): RawSourceMap {
    if (edits.length === 0) {
        return sourceMapJson;
    }

    const oldLineStarts = buildLineStarts(originalCode);
    const newLineStarts = buildLineStartsAfterEdits(originalCode, edits);
    // Edits and generated positions are ordered. Only the first VLQ in each
    // segment (the generated column delta) and line separators can change.
    const { mappings } = sourceMapJson;
    const parts: string[] = [];
    const delta = { value: 0, rest: 0 };
    let oldLine = 0;
    let oldColumn = 0;
    let newLine = 0;
    let newColumn = 0;
    let shift = 0;
    let editIndex = 0;
    let copied = 0;
    for (let i = 0; i < mappings.length;) {
        const separator = i;
        const previousOldLine = oldLine;
        while (mappings[i] === ',' || mappings[i] === ';') {
            if (mappings[i++] === ';') {
                oldLine++;
                oldColumn = 0;
            }
        }
        if (i === mappings.length) {
            break;
        }
        vlq.decode(mappings, i, delta);
        oldColumn += delta.value;
        const offset = oldLineStarts[oldLine] + oldColumn;
        while (editIndex < edits.length && edits[editIndex].end <= offset) {
            const edit = edits[editIndex++];
            shift += edit.newText.length - (edit.end - edit.start);
        }
        const adjusted = Math.min(offset, edits[editIndex]?.start ?? Infinity) + shift;
        const previousLine = newLine;
        while (newLineStarts[newLine + 1] <= adjusted) {
            newLine++;
        }
        const lines = newLine - previousLine;
        const column = adjusted - newLineStarts[newLine];
        const change = column - (lines ? 0 : newColumn);
        if (change !== delta.value || lines !== oldLine - previousOldLine) {
            parts.push(
                mappings.slice(copied, separator),
                lines ? ';'.repeat(lines) : separator ? ',' : '',
                vlq.encode(change)
            );
            copied = delta.rest;
        }
        newColumn = column;
        i = delta.rest;
        while (i < mappings.length && mappings[i] !== ',' && mappings[i] !== ';') {
            i++;
        }
    }
    parts.push(mappings.slice(copied));
    return { ...sourceMapJson, mappings: parts.join('') };
}

function buildLineStarts(text: string): number[] {
    const starts: number[] = [0];
    let pos = 0;
    while (true) {
        const nl = text.indexOf('\n', pos);
        if (nl === -1) {
            break;
        }
        starts.push(nl + 1);
        pos = nl + 1;
    }
    return starts;
}

/**
 * Compute line starts for the code that results from applying `edits` to
 * `originalCode`, without materialising the full new string.
 */
function buildLineStartsAfterEdits(originalCode: string, edits: readonly TextEdit[]): number[] {
    const starts: number[] = [0];
    let oldPos = 0;
    let newPos = 0;

    for (const edit of edits) {
        // Scan unchanged region [oldPos, edit.start) for newlines
        let from = oldPos;
        while (true) {
            const nl = originalCode.indexOf('\n', from);
            if (nl === -1 || nl >= edit.start) {
                break;
            }
            starts.push(newPos + (nl - oldPos) + 1);
            from = nl + 1;
        }
        newPos += edit.start - oldPos;

        // Scan replacement text for newlines
        let replFrom = 0;
        while (true) {
            const nl = edit.newText.indexOf('\n', replFrom);
            if (nl === -1) {
                break;
            }
            starts.push(newPos + nl + 1);
            replFrom = nl + 1;
        }
        newPos += edit.newText.length;

        oldPos = edit.end;
    }

    // Scan remaining unchanged text after last edit
    let from = oldPos;
    while (true) {
        const nl = originalCode.indexOf('\n', from);
        if (nl === -1) {
            break;
        }
        starts.push(newPos + (nl - oldPos) + 1);
        from = nl + 1;
    }

    return starts;
}
