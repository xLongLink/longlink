/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import '@/vs/workbench/browser/parts/sidebar/media/sidebarpart.css';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { localize2 } from '@vswork/core/nls.js';
import { Categories } from '@vswork/platform/action/common/actionCommonCategories.js';
import { Action2, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';

import { SideBarVisibleContext } from '@/vs/workbench/common/contextkeys.js';
import { ViewContainerLocation } from '@/vs/workbench/common/views.js';
import { IWorkbenchLayoutService, Parts } from '@/vs/workbench/services/layout/browser/layoutService.js';
import { IPaneCompositePartService } from '@/vs/workbench/services/panecomposite/browser/panecomposite.js';

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'workbench.action.closeSidebar',
                title: localize2('closeSidebar', 'Close Primary Side Bar'),
                category: Categories.View,
                f1: true,
                precondition: SideBarVisibleContext
            });
        }

        run(accessor: ServicesAccessor): void {
            accessor.get(IWorkbenchLayoutService).setPartHidden(true, Parts.SIDEBAR_PART);
        }
    }
);

export class FocusSideBarAction extends Action2 {
    constructor() {
        super({
            id: 'workbench.action.focusSideBar',
            title: localize2('focusSideBar', 'Focus into Primary Side Bar'),
            category: Categories.View,
            f1: true,
            keybinding: {
                weight: KeybindingWeight.WorkbenchContrib,
                when: null,
                primary: KeyMod.CtrlCmd | KeyCode.Digit0
            }
        });
    }

    run(accessor: ServicesAccessor): Promise<void> {
        return asPromise(() => {
            const layoutService = accessor.get(IWorkbenchLayoutService);
            const paneCompositeService = accessor.get(IPaneCompositePartService);

            // Show side bar
            if (!layoutService.isVisible(Parts.SIDEBAR_PART)) {
                layoutService.setPartHidden(false, Parts.SIDEBAR_PART);
            }

            // Focus into active viewlet
            const viewlet = paneCompositeService.getActivePaneComposite(ViewContainerLocation.Sidebar);
            viewlet?.focus();
        });
    }
}

registerAction2(FocusSideBarAction);
