/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { URI } from '@vswork/core/common/uri.js';

import { createDecorator } from '@/vs/platform/instantiation/common/instantiation.js';

export const IDownloadService = createDecorator<IDownloadService>('downloadService');

export interface IDownloadService {
    readonly _serviceBrand: undefined;

    download(uri: URI, to: URI, callSite: string, cancellationToken?: CancellationToken): Promise<void>;
}
