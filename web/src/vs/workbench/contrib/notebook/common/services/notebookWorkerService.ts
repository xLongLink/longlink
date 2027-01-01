/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '@vswork/core/common/uri.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';

import { INotebookDiffResult } from '@/vs/workbench/contrib/notebook/common/notebookCommon.js';

export const ID_NOTEBOOK_EDITOR_WORKER_SERVICE = 'notebookEditorWorkerService';
export const INotebookEditorWorkerService = createDecorator<INotebookEditorWorkerService>(
    ID_NOTEBOOK_EDITOR_WORKER_SERVICE
);

export interface INotebookEditorWorkerService {
    readonly _serviceBrand: undefined;

    canComputeDiff(original: URI, modified: URI): boolean;
    computeDiff(original: URI, modified: URI): Promise<INotebookDiffResult>;
    canPromptRecommendation(model: URI): Promise<boolean>;
}
