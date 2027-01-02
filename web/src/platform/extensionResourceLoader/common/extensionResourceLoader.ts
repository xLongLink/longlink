/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '@/base/common/uri.js';

import { createDecorator } from '@/platform/instantiation/common/instantiation.js';
export const IExtensionResourceLoaderService = createDecorator<IExtensionResourceLoaderService>(
    'extensionResourceLoaderService'
);

/**
 * A service useful for reading resources from within extensions.
 */
export interface IExtensionResourceLoaderService {
    readonly _serviceBrand: undefined;

    /**
     * Read a certain resource within an extension.
     */
    readExtensionResource(uri: URI): Promise<string>;
}
