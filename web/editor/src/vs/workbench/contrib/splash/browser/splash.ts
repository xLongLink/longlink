/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import { IPartsSplash } from '@vswork/platform/theme/common/themeService.js';

export const ISplashStorageService = createDecorator<ISplashStorageService>('ISplashStorageService');

export interface ISplashStorageService {
    readonly _serviceBrand: undefined;

    saveWindowSplash(splash: IPartsSplash): Promise<void>;
}
