/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Event } from '@vswork/core/common/event.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';

import { INotebookCellStatusBarItemList, INotebookCellStatusBarItemProvider } from '@/vs/workbench/contrib/notebook/common/notebookCommon.js';

export const INotebookCellStatusBarService =
    createDecorator<INotebookCellStatusBarService>('notebookCellStatusBarService');

export interface INotebookCellStatusBarService {
    readonly _serviceBrand: undefined;

    readonly onDidChangeProviders: Event<void>;
    readonly onDidChangeItems: Event<void>;

    registerCellStatusBarItemProvider(provider: INotebookCellStatusBarItemProvider): IDisposable;

    getStatusBarItemsForCell(
        docUri: URI,
        cellIndex: number,
        viewType: string,
        token: CancellationToken
    ): Promise<INotebookCellStatusBarItemList[]>;
}
