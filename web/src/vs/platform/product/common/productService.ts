/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IProductConfiguration } from '@vswork/core/common/product.js';

import { createDecorator } from '@/vs/platform/instantiation/common/instantiation.js';

export const IProductService = createDecorator<IProductService>('productService');

export interface IProductService extends Readonly<IProductConfiguration> {
    readonly _serviceBrand: undefined;
}

export const productSchemaId = 'vscode://schemas/vscode-product';
