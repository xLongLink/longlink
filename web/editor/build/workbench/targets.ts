/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const workbench = 'vs/workbench/workbench.web.main.internal';
export const webScripts = [
    'vs/editor/common/services/editorWebWorkerMain',
    'vs/workbench/contrib/notebook/common/services/notebookWebWorkerMain',
    'vs/workbench/services/languageDetection/browser/languageDetectionWebWorkerMain',
    'vs/workbench/services/search/worker/localFileSearchMain',
    'vs/workbench/contrib/output/common/outputLinkComputerMain',
    'vs/workbench/contrib/mediaPreview/browser/imageEncoderWorkerMain',
    'vs/workbench/services/textMate/browser/backgroundTokenization/worker/textMateTokenizationWorker.workerMain',
    'vs/workbench/services/keybinding/browser/keyboardLayouts/layout.contribution.linux',
    'vs/workbench/services/keybinding/browser/keyboardLayouts/layout.contribution.darwin',
    'vs/workbench/services/keybinding/browser/keyboardLayouts/layout.contribution.win'
];
