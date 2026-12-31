/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as ts from 'typescript6';

// ============================================================================
// Types
// ============================================================================

export interface ISpan {
    start: ts.LineAndCharacter;
    end: ts.LineAndCharacter;
}

export interface ILocalizeCall {
    keySpan: ISpan;
    key: string | { key: string; comment: string[] };
    valueSpan: ISpan;
    value: string;
}

type LocalizeName = 'localize' | 'localize2';

export function analyzeLocalizeCalls(contents: string) {
    const calls: Record<LocalizeName, ILocalizeCall[]> = { localize: [], localize2: [] };
    if (!contents.includes('/nls') || !contents.includes('localize')) {
        return calls;
    }

    const filename = 'file.ts';
    const file = ts.createSourceFile(filename, contents, ts.ScriptTarget.Latest, true);
    const options: ts.CompilerOptions = { noResolve: true, noLib: true, types: [] };
    const host = ts.createCompilerHost(options);
    host.getSourceFile = (name) => (name === filename ? file : undefined);
    const checker = ts.createProgram([filename], options, host).getTypeChecker();
    const imports = new Map<ts.Symbol, LocalizeName | '*'>();

    function register(identifier: ts.Identifier, name: string) {
        const symbol = checker.getSymbolAtLocation(identifier);
        if (symbol && (name === '*' || name === 'localize' || name === 'localize2')) {
            imports.set(symbol, name);
        }
    }

    function isNls(node: ts.Expression) {
        return ts.isStringLiteral(node) && /\/nls(?:\.js)?$/.test(node.text);
    }

    for (const statement of file.statements) {
        if (
            ts.isImportEqualsDeclaration(statement) &&
            ts.isExternalModuleReference(statement.moduleReference) &&
            isNls(statement.moduleReference.expression)
        ) {
            register(statement.name, '*');
        } else if (ts.isImportDeclaration(statement) && isNls(statement.moduleSpecifier)) {
            const bindings = statement.importClause?.namedBindings;
            if (bindings && ts.isNamespaceImport(bindings)) {
                register(bindings.name, '*');
            } else if (bindings) {
                for (const binding of bindings.elements) {
                    register(binding.name, (binding.propertyName ?? binding.name).text);
                }
            }
        }
    }

    function span(node: ts.Expression): ISpan {
        return {
            start: file.getLineAndCharacterOfPosition(node.getStart()),
            end: file.getLineAndCharacterOfPosition(node.getEnd())
        };
    }

    function visit(node: ts.Node): void {
        if (ts.isCallExpression(node) && node.arguments.length >= 2) {
            const callee = node.expression;
            const receiver = ts.isPropertyAccessExpression(callee) ? callee.expression : callee;
            const symbol = ts.isIdentifier(receiver) && checker.getSymbolAtLocation(receiver);
            const binding = symbol && imports.get(symbol);
            const name = ts.isPropertyAccessExpression(callee) ? binding === '*' && callee.name.text : binding;
            if (name === 'localize' || name === 'localize2') {
                const [key, value] = node.arguments;
                calls[name].push({
                    key: localizeKey(key),
                    keySpan: span(key),
                    value: literal(value),
                    valueSpan: span(value)
                });
            }
        }
        ts.forEachChild(node, visit);
    }

    if (imports.size) {
        visit(file);
    }
    return calls;
}

// ============================================================================
// Text Model for patching
// ============================================================================

export class TextModel {
    private lines: string[];
    private lineEndings: string[];

    constructor(contents: string) {
        const regex = /\r\n|\r|\n/g;
        let index = 0;
        let match: RegExpExecArray | null;

        this.lines = [];
        this.lineEndings = [];

        while ((match = regex.exec(contents))) {
            this.lines.push(contents.substring(index, match.index));
            this.lineEndings.push(match[0]);
            index = regex.lastIndex;
        }

        if (contents.length > 0) {
            this.lines.push(contents.substring(index, contents.length));
            this.lineEndings.push('');
        }
    }

    get(index: number): string {
        return this.lines[index];
    }

    set(index: number, line: string): void {
        this.lines[index] = line;
    }

    get lineCount(): number {
        return this.lines.length;
    }

    /**
     * Applies patch(es) to the model.
     * Multiple patches must be ordered.
     * Does not support patches spanning multiple lines.
     */
    apply(span: ISpan, content: string): void {
        const startLineNumber = span.start.line;
        const endLineNumber = span.end.line;

        const startLine = this.lines[startLineNumber] || '';
        const endLine = this.lines[endLineNumber] || '';

        this.lines[startLineNumber] = [
            startLine.substring(0, span.start.character),
            content,
            endLine.substring(span.end.character)
        ].join('');

        for (let i = startLineNumber + 1; i <= endLineNumber; i++) {
            this.lines[i] = '';
        }
    }

    toString(): string {
        let result = '';
        for (let i = 0; i < this.lines.length; i++) {
            result += this.lines[i] + this.lineEndings[i];
        }
        return result;
    }
}

function literal(node: ts.Expression): string {
    if (ts.isStringLiteralLike(node)) return node.text;
    throw new Error(`Expected a localization string literal: ${node.getText()}`);
}

function localizeKey(node: ts.Expression): ILocalizeCall['key'] {
    if (!ts.isObjectLiteralExpression(node)) return literal(node);
    let key: string | undefined;
    let comment: string[] = [];
    for (const field of node.properties) {
        if (ts.isPropertyAssignment(field)) {
            const name = ts.isIdentifier(field.name) || ts.isStringLiteral(field.name) ? field.name.text : undefined;
            if (name === 'key') {
                key = literal(field.initializer);
                continue;
            }
            if (name === 'comment' && ts.isArrayLiteralExpression(field.initializer)) {
                comment = field.initializer.elements.map(literal);
                continue;
            }
        }
        throw new Error(`Invalid localization field: ${field.getText()}`);
    }
    if (key === undefined) throw new Error(`Missing localization key: ${node.getText()}`);
    return { key, comment };
}
