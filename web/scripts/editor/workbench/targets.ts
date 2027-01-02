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
