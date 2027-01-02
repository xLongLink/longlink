/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@/base/common/async.js';
import { InstantiationType, registerSingleton } from '@/platform/instantiation/common/extensions.js';
import { IPartsSplash } from '@/platform/theme/common/themeService.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/workbench/common/contributions.js';
import { PartsSplash } from '@/workbench/contrib/splash/browser/partsSplash.js';
import { ISplashStorageService } from '@/workbench/contrib/splash/browser/splash.js';

registerSingleton(
    ISplashStorageService,
    class SplashStorageService implements ISplashStorageService {
        declare readonly _serviceBrand: undefined;

        saveWindowSplash(splash: IPartsSplash): Promise<void> {
            return asPromise(() => {
                const raw = JSON.stringify(splash);
                localStorage.setItem('monaco-parts-splash', raw);
            });
        }
    },
    InstantiationType.Delayed
);

registerWorkbenchContribution2(PartsSplash.ID, PartsSplash, WorkbenchPhase.BlockStartup);
