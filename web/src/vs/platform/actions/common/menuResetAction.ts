/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize2 } from '@vswork/core/nls.js';

import { Categories } from '@/vs/platform/action/common/actionCommonCategories.js';
import { ServicesAccessor } from '@/vs/platform/instantiation/common/instantiation.js';
import { ILogService } from '@/vs/platform/log/common/log.js';
import { Action2, IMenuService } from '@/vs/platform/actions/common/actions.js';

export class MenuHiddenStatesReset extends Action2 {
    constructor() {
        super({
            id: 'menu.resetHiddenStates',
            title: localize2('title', 'Reset All Menus'),
            category: Categories.View,
            f1: true
        });
    }

    run(accessor: ServicesAccessor): void {
        accessor.get(IMenuService).resetHiddenStates();
        accessor.get(ILogService).info('did RESET all menu hidden states');
    }
}
