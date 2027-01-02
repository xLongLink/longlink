/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as ts from 'typescript6';

interface ILocalizeCall {
    name: LocalizeName;
    keyStart: number;
    keyEnd: number;
    messageStart: number;
    messageEnd: number;
    key: string;
    value: string;
}

type LocalizeName = 'localize' | 'localize2';

export function analyzeLocalizeCalls(contents: string) {
    const calls: ILocalizeCall[] = [];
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

    function visit(node: ts.Node): void {
        if (ts.isCallExpression(node) && node.arguments.length >= 2) {
            const callee = node.expression;
            const receiver = ts.isPropertyAccessExpression(callee) ? callee.expression : callee;
            const symbol = ts.isIdentifier(receiver) && checker.getSymbolAtLocation(receiver);
            const binding = symbol && imports.get(symbol);
            const name = ts.isPropertyAccessExpression(callee) ? binding === '*' && callee.name.text : binding;
            if (name === 'localize' || name === 'localize2') {
                const [key, value] = node.arguments;
                calls.push({
                    name,
                    keyStart: key.getStart(file),
                    keyEnd: key.getEnd(),
                    messageStart: value.getStart(file),
                    messageEnd: value.getEnd(),
                    key: localizeKey(key),
                    value: literal(value)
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

function literal(node: ts.Expression): string {
    if (ts.isStringLiteralLike(node)) return node.text;
    throw new Error(`Expected a localization string literal: ${node.getText()}`);
}

function localizeKey(node: ts.Expression): string {
    if (!ts.isObjectLiteralExpression(node)) return literal(node);
    let key: string | undefined;
    for (const field of node.properties) {
        if (ts.isPropertyAssignment(field)) {
            const name = ts.isIdentifier(field.name) || ts.isStringLiteral(field.name) ? field.name.text : undefined;
            if (name === 'key') {
                key = literal(field.initializer);
                continue;
            }
            if (name === 'comment' && ts.isArrayLiteralExpression(field.initializer)) {
                field.initializer.elements.forEach(literal);
                continue;
            }
        }
        throw new Error(`Invalid localization field: ${field.getText()}`);
    }
    if (key === undefined) throw new Error(`Missing localization key: ${node.getText()}`);
    return key;
}
