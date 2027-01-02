/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { copyRuntime, runtimeFiles } from '@web/scripts/editor/runtime';

test('copies linked browser assets and reports missing files', async (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'editor-assets-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const modules = path.join(root, 'node_modules');
    const output = path.join(root, 'out');
    const installed = path.resolve(import.meta.dir, '../../../node_modules');
    fs.mkdirSync(modules);
    for (const name of ['@vscode', '@xterm', 'vscode-oniguruma', 'vscode-textmate']) {
        fs.symlinkSync(path.join(installed, name), path.join(modules, name), 'junction');
    }
    const linked = path.join(root, 'linked');
    fs.mkdirSync(path.join(linked, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(linked, 'dist/jschardet.min.js'), '\uFEFFdetect()');
    fs.writeFileSync(path.join(linked, 'dist/unused.js'), 'unused()');
    fs.symlinkSync(linked, path.join(modules, 'jschardet'), 'junction');

    await copyRuntime(output, modules);

    assert.equal(fs.readFileSync(path.join(output, 'node_modules/jschardet/dist/jschardet.min.js'), 'utf8'), 'detect()');
    assert.ok(!fs.existsSync(path.join(output, 'node_modules/jschardet/dist/unused.js')));
    const files = runtimeFiles(modules);
    assert.ok(!files.has('node_modules/@vscode/tree-sitter-wasm/wasm/tree-sitter-python.wasm'));
    const diff = fs.readFileSync(path.join(installed, '@vscode/diff/dist/flatDiffResult.js'), 'utf8');
    const wasm = diff.match(/diff_wasm_bg-[\w-]+\.wasm/)?.[0];
    assert.ok(wasm);
    const asset = `node_modules/@vscode/diff/dist/${wasm}`;
    assert.deepEqual(fs.readFileSync(path.join(output, asset)), fs.readFileSync(files.get(asset)!));

    fs.unlinkSync(path.join(linked, 'dist/jschardet.min.js'));
    assert.throws(() => runtimeFiles(modules), /Missing runtime asset: jschardet\/dist\/jschardet.min.js/);
});
