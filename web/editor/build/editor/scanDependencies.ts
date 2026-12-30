/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import ts from 'typescript';

const scanner = new Bun.Transpiler({ loader: 'ts', trimUnusedImports: false, deadCodeElimination: false });

export function scanDependencies(fileName: string, source: string): { imports: string[]; references: string[] } {
    // Bun skips type-only imports and triple-slash references, and includes ordinary require calls.
    // An import expression can be in a type position even without a `type` keyword.
    if (!fileName.endsWith('.d.ts') && !/\b(?:type|require)\b|\bimport\s*[(/]|\/\/\/\s*</.test(source)) {
        try {
            return { imports: scanner.scanImports(source).map((entry) => entry.path), references: [] };
        } catch {
            // Incomplete edits still need dependency tracking while TypeScript reports syntax errors.
        }
    }
    const info = ts.preProcessFile(source);
    return {
        imports: info.importedFiles.map((entry) => entry.fileName),
        references: info.referencedFiles.map((entry) => entry.fileName)
    };
}
