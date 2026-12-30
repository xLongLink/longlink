/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { compileEditor } from '../../build/editor/compilation.ts';
import { extractEditor } from '../../build/editor/standalone.ts';
import { shake } from '../../build/editor/treeshaking.ts';

test('shaken editor modules compile with local exports, merged types and computed keys', (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'editor-shake-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const compilerOptions = { target: 'es2024', module: 'esnext', strict: true, types: [], skipLibCheck: true };
    fs.writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({ compilerOptions }));
    fs.writeFileSync(
        path.join(root, 'model.ts'),
        `
        export const key = 'value';
        export interface Model { [key]: number }
        export function read(model: Model) { return model[key]; }
        export type Entry = [number];
        export const Entry = { is(value: unknown): value is Entry { return Array.isArray(value); } };
        export function unused() {}
    `
    );
    fs.writeFileSync(path.join(root, 'api.ts'), `import * as model from './model'; export { model };`);
    fs.writeFileSync(
        path.join(root, 'main.ts'),
        `
        import { model } from './api';
        console.log(model.Entry.is([model.read({ value: 1 })]));
    `
    );
    const result = shake({
        sourcesRoot: root,
        entryPoints: ['main.ts'],
        inlineEntryPoints: [],
        typings: [],
        compilerOptions,
        shakeLevel: 2,
        importIgnorePattern: /\.css$/
    });
    for (const name of ['main.ts', 'api.ts', 'model.ts']) {
        const file = path.join(root, name);
        fs.writeFileSync(file, result[file]);
    }
    assert.doesNotMatch(result[path.join(root, 'model.ts')], /unused/);
    compileEditor(root);
});

test('editor extraction copies runtime and type-only assets without modifying external dependencies', (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'editor-extraction-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const sourcesRoot = path.join(root, 'src');
    const destRoot = path.join(root, 'out');
    const dependency = path.join(root, 'dependency.ts');
    const typings = path.join(root, 'node_modules/@vscode/tree-sitter-wasm/wasm/web-tree-sitter.d.ts');
    fs.mkdirSync(path.dirname(typings), { recursive: true });
    fs.writeFileSync(typings, 'export interface Parser {}');
    fs.mkdirSync(path.join(sourcesRoot, 'typings'), { recursive: true });
    fs.writeFileSync(
        path.join(sourcesRoot, 'typings/assets.d.ts'),
        `declare module '*.data' { export interface Payload { value: number } }`
    );
    fs.writeFileSync(
        path.join(sourcesRoot, 'tsconfig.monaco.json'),
        JSON.stringify({
            compilerOptions: { target: 'es2024', types: [], skipLibCheck: true },
            include: ['typings/assets.d.ts']
        })
    );
    const original = 'export const value = 42;\nexport const unused = 0;';
    fs.writeFileSync(dependency, original);
    fs.writeFileSync(
        path.join(sourcesRoot, 'main.ts'),
        `import 'runtime.data'; import { value } from '../dependency'; console.log(value);`
    );
    fs.writeFileSync(
        path.join(sourcesRoot, 'types.ts'),
        `
		import { type Payload } from 'import.data';
		export { type Payload as Other } from 'export.data';
		export type Pair = [Payload, import('query.data').Payload];
		console.log(null as unknown as Pair);
	`
    );
    fs.writeFileSync(
        path.join(sourcesRoot, 'loader.ts'),
        `declare function require(name: string): unknown; require('ignored.data');`
    );
    fs.writeFileSync(path.join(sourcesRoot, 'ignored.data'), 'not an editor asset');
    const assets = ['runtime.data', 'import.data', 'export.data', 'query.data'];
    for (const asset of assets) {
        fs.writeFileSync(path.join(sourcesRoot, asset), asset);
    }
    extractEditor({
        sourcesRoot,
        destRoot,
        tsOutDir: '../esm',
        entryPoints: ['main.ts', 'types.ts', 'loader.ts'],
        inlineEntryPoints: [],
        typings: [],
        shakeLevel: 1,
        importIgnorePattern: /\.(css|data)$/
    });
    for (const asset of assets) {
        assert.equal(fs.readFileSync(path.join(destRoot, asset), 'utf8'), asset);
    }
    assert.equal(fs.existsSync(path.join(destRoot, 'ignored.data')), false);
    assert.match(fs.readFileSync(path.join(destRoot, 'main.ts'), 'utf8'), /console\.log\(value\)/);
    assert.equal(fs.readFileSync(dependency, 'utf8'), original);
    assert.equal(
        fs.readFileSync(path.join(destRoot, '@vscode/tree-sitter-wasm.d.ts'), 'utf8'),
        'export interface Parser {}'
    );
});
