/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { globSync } from 'node:fs';

export const workbench = 'workbench/workbench.web.main.internal';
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
    '@xterm/addon-clipboard': ['lib/addon-clipboard.mjs'],
    '@xterm/addon-image': ['lib/addon-image.mjs'],
    '@xterm/addon-ligatures': ['lib/addon-ligatures.mjs'],
    '@xterm/addon-progress': ['lib/addon-progress.mjs'],
    '@xterm/addon-search': ['lib/addon-search.mjs'],
    '@xterm/addon-serialize': ['lib/addon-serialize.mjs'],
    '@xterm/addon-unicode11': ['lib/addon-unicode11.mjs'],
    '@xterm/addon-webgl': ['lib/addon-webgl.mjs'],
    '@xterm/xterm': ['lib/xterm.mjs'],
    jschardet: ['dist/jschardet.min.js'],
    'vscode-oniguruma': ['release/main.js', 'release/onig.wasm'],
    'vscode-textmate': ['release/main.js', 'release/wasm/main.js', 'release/wasm/vscode-textmate.wasm']
};
