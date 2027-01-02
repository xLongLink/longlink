/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { InstantiationType, registerSingleton } from '@/platform/instantiation/common/extensions.js';
import { IMenuService, registerAction2 } from '@/platform/actions/common/actions.js';
import { MenuHiddenStatesReset } from '@/platform/actions/common/menuResetAction.js';
import { MenuService } from '@/platform/actions/common/menuService.js';

registerSingleton(IMenuService, MenuService, InstantiationType.Delayed);

registerAction2(MenuHiddenStatesReset);
