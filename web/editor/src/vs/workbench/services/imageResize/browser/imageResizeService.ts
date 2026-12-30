/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ImageResizeService } from '@vswork/platform/imageResize/browser/imageResizeService.js';
import { IImageResizeService } from '@vswork/platform/imageResize/common/imageResizeService.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';

registerSingleton(IImageResizeService, ImageResizeService, InstantiationType.Delayed);
