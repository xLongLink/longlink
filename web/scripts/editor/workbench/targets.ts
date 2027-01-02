/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { globSync } from 'node:fs';
import { addonExports, xtermModule } from '@/workbench/contrib/terminal/browser/xterm/modules';

export { workbenchEntry as workbench } from '@/workbench/browser/session';
export const workers = [
    'editor/common/services/editorWebWorkerMain',
    'workbench/contrib/notebook/common/services/notebookWebWorkerMain',
    'workbench/contrib/output/common/outputLinkComputerMain',
    'workbench/contrib/mediaPreview/browser/imageEncoderWorkerMain',
    'workbench/services/textMate/browser/backgroundTokenization/worker/textMateTokenizationWorker.workerMain'
];

const highlights = new URL('../../../src/editor/common/languages/highlights/', import.meta.url);

export const runtimeAssets = {
    '@vscode/diff': ['dist/index.js', 'dist/api.js', 'dist/flatDiffResult.js', 'dist/worker.js', 'dist/diff_wasm_bg-*.wasm'],
    '@vscode/iconv-lite-umd': ['lib/iconv-lite-umd.js'],
    '@vscode/tree-sitter-wasm': [
        'wasm/tree-sitter.js',
        'wasm/tree-sitter.wasm',
        ...globSync('*.scm', { cwd: highlights }).map((file) => `wasm/tree-sitter-${file.slice(0, -4)}.wasm`)
    ],
    ...Object.fromEntries(['xterm', ...Object.keys(addonExports).map(name => `addon-${name}`)]
        .map(name => [`@xterm/${name}`, [xtermModule(name)]])),
    jschardet: ['dist/jschardet.min.js'],
    'vscode-oniguruma': ['release/main.js', 'release/onig.wasm'],
    'vscode-textmate': ['release/main.js', 'release/wasm/main.js', 'release/wasm/vscode-textmate.wasm']
};
