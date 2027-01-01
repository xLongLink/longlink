/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ImageResizeService } from '@/vs/platform/imageResize/browser/imageResizeService.js';
import { IImageResizeService } from '@/vs/platform/imageResize/common/imageResizeService.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';

registerSingleton(IImageResizeService, ImageResizeService, InstantiationType.Delayed);
