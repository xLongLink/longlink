/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const workbench = 'workbench/workbench.web.main.internal';
export const workers = [
    'editor/common/services/editorWebWorkerMain',
    'workbench/contrib/notebook/common/services/notebookWebWorkerMain',
    'workbench/contrib/output/common/outputLinkComputerMain',
    'workbench/contrib/mediaPreview/browser/imageEncoderWorkerMain',
    'workbench/services/textMate/browser/backgroundTokenization/worker/textMateTokenizationWorker.workerMain'
];

export const runtimePackages = [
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
];
