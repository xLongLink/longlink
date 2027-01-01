/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { ResourceSet } from '@vswork/core/common/map.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';

import { ISearchComplete, ISearchProgressItem, ITextQuery } from '@/vs/workbench/services/search/common/search.js';

export const INotebookSearchService = createDecorator<INotebookSearchService>('notebookSearchService');

export interface INotebookSearchService {
    readonly _serviceBrand: undefined;

    notebookSearch(
        query: ITextQuery,
        token: CancellationToken | undefined,
        searchInstanceID: string,
        onProgress?: (result: ISearchProgressItem) => void
    ): { openFilesToScan: ResourceSet; completeData: Promise<ISearchComplete>; allScannedFiles: Promise<ResourceSet> };
}
