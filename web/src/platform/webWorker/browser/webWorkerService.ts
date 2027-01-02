/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '@/base/common/uri.js';
import { IWebWorkerClient } from '@/base/common/worker/webWorker.js';

import { createDecorator } from '@/platform/instantiation/common/instantiation.js';

export const IWebWorkerService = createDecorator<IWebWorkerService>('IWebWorkerService');

export interface WebWorkerDescriptor {
    readonly esmModuleLocation: URI | (() => URI);
    readonly label: string;
}

export interface IWebWorkerService {
    readonly _serviceBrand: undefined;

    createWorkerClient<T extends object>(descriptor: WebWorkerDescriptor): IWebWorkerClient<T>;

    getWorkerUrl(descriptor: WebWorkerDescriptor): string;
}
