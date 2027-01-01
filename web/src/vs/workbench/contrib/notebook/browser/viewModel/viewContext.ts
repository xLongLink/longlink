/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IBaseCellEditorOptions } from '@/vs/workbench/contrib/notebook/browser/notebookBrowser.js';
import { NotebookOptions } from '@/vs/workbench/contrib/notebook/browser/notebookOptions.js';
import { NotebookEventDispatcher } from '@/vs/workbench/contrib/notebook/browser/viewModel/eventDispatcher.js';

export class ViewContext {
    constructor(
        readonly notebookOptions: NotebookOptions,
        readonly eventDispatcher: NotebookEventDispatcher,
        readonly getBaseCellEditorOptions: (language: string) => IBaseCellEditorOptions
    ) {}
}
