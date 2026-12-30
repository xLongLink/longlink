/* SPDX-License-Identifier: MIT */

import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { BuildFile } from '../core/buildFiles.ts';
import ts from 'typescript';

import { isObject, isStringArray } from './json.ts';

// TypeScript emits a numeric version, while source-map 0.6 declares a string.
type EditorSourceMap = Omit<NonNullable<BuildFile['sourceMap']>, 'version'> & { version: 3 };

function isSourceMap(map: unknown): map is EditorSourceMap {
    return (
        isObject(map) &&
        map.version === 3 &&
        typeof map.mappings === 'string' &&
        isStringArray(map.names) &&
        isStringArray(map.sources) &&
        (map.sourcesContent === undefined || isStringArray(map.sourcesContent)) &&
        (map.file === undefined || typeof map.file === 'string') &&
        (map.sourceRoot === undefined || typeof map.sourceRoot === 'string')
    );
}

export function compileEditor(src: string) {
    const rootDir = path.resolve(src);
    const config = ts.readConfigFile(path.join(rootDir, 'tsconfig.json'), (file) => ts.sys.readFile(file));
    const check = (diagnostics: readonly ts.Diagnostic[]) => {
        if (diagnostics.length)
            throw new Error(
                ts.formatDiagnostics(diagnostics, {
                    getCurrentDirectory: () => process.cwd(),
                    getCanonicalFileName: (file) => file,
                    getNewLine: () => '\n'
                })
            );
    };
    if (config.error) check([config.error]);
    // The extracted tree includes worker entry points outside the editor project globs.
    const { fileNames, options, errors } = ts.parseJsonConfigFileContent(
        { ...config.config, include: ['**/*.ts'], exclude: [] },
        ts.sys,
        rootDir,
        { rootDir, inlineSources: true, sourceMap: true, sourceRoot: pathToFileURL(rootDir).href }
    );
    check(errors);
    const program = ts.createProgram(fileNames, options);
    check(ts.getPreEmitDiagnostics(program));
    const outputs = new Map<string, string>();
    const result = program.emit(undefined, (name, text) => outputs.set(name, text));
    check(result.diagnostics);
    const files = [];
    for (const [name, text] of outputs) {
        if (!name.endsWith('.js')) continue;
        const file: Omit<BuildFile, 'sourceMap'> = new BuildFile({
            base: options.outDir,
            path: name,
            contents: Buffer.from(text)
        });
        const sourceMap: unknown = JSON.parse(outputs.get(`${name}.map`)!);
        if (!isSourceMap(sourceMap)) throw new Error(`Invalid source map for ${name}`);
        files.push(Object.assign(file, { sourceMap }));
    }
    return files;
}
