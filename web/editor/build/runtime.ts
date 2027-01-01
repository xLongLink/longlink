/* SPDX-License-Identifier: MIT */

import { existsSync } from 'node:fs';
import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

import { file, Glob, write } from 'bun';

import { getProductionDependencies } from '@web/editor/build/core/dependencies.ts';
import { createGlobFilter } from '@web/editor/build/core/glob.ts';
import { mapWithConcurrency, MAX_CONCURRENT_FILE_OPERATIONS, UTF8_BOM } from '@web/editor/build/core/transpile.ts';

export function runtimeFiles() {
    const assets = new Glob('**/*');
    const files = new Map<string, string>();
    const includeDependency = createGlobFilter(
        [
            '**',
            '!**/node_modules/**/*.{txt,json,md,ts,js.map,mjs.map}',
            '!**/node_modules/**/{LICENSE,CONTRIBUTORS}',
            '!**/node_modules/**/{docs,example,examples}/**',
            '!**/node_modules/jschardet/index.js',
            '!**/node_modules/jschardet/src/**',
            '!**/node_modules/jschardet/dist/jschardet.js',
            '!**/node_modules/vscode-textmate/webpack.config.js',
            '!**/node_modules/@xterm/xterm/src/**',
            '!**/node_modules/@xterm/addon-{clipboard,image,ligatures,progress,search,unicode11,webgl}/{src,out}/**',
            '!**/node_modules/@xterm/addon-search/fixtures/**',
            '!**/package-lock.json',
            '!**/{test,tests}/**',
            '!node_modules/**/node_modules/**'
        ],
        false
    );
    const packages = getProductionDependencies(path.resolve(import.meta.dir, '../..'), [
        '@vscode/diff',
        '@vscode/iconv-lite-umd',
        '@vscode/tree-sitter-wasm',
        '@xterm/addon-clipboard',
        '@xterm/addon-image',
        '@xterm/addon-ligatures',
        '@xterm/addon-progress',
        '@xterm/addon-search',
        '@xterm/addon-serialize',
        '@xterm/addon-unicode11',
        '@xterm/addon-webgl',
        '@xterm/xterm',
        'jschardet',
        'katex',
        'socket.io-client',
        'vscode-oniguruma',
        'vscode-textmate'
    ]);
    for (const [name, source] of packages) {
        const prefix = path.join('node_modules', name);
        for (const relative of assets.scanSync({ cwd: source })) {
            const target = path.join(prefix, relative).replaceAll('\\', '/');
            const grammar = /^node_modules\/@vscode\/tree-sitter-wasm\/wasm\/tree-sitter-(.+)\.wasm$/.exec(target);
            if (grammar && !existsSync(path.join(import.meta.dir, '../../src/vs/editor/common/languages/highlights', `${grammar[1]}.scm`))) continue;
            if (includeDependency(target)) {
                files.set(target, path.join(source, relative));
            }
        }
    }
    return files;
}

export async function copyRuntime(destination: string) {
    await mapWithConcurrency([...runtimeFiles()], MAX_CONCURRENT_FILE_OPERATIONS, async ([relative, source]) => {
        const target = path.join(destination, relative);
        await mkdir(path.dirname(target), { recursive: true });
        // Strip the UTF-8 BOM without decoding binary assets.
        const input = file(source);
        if (UTF8_BOM.equals(await input.slice(0, UTF8_BOM.length).bytes())) {
            await write(target, input.slice(UTF8_BOM.length));
        } else {
            await copyFile(source, target);
        }
    });
}
