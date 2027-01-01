/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@/vs/base/common/async.js';
import { KeyCode } from '@/vs/base/common/keyCodes.js';
import { localize2 } from '@/vs/nls.js';
import { Categories } from '@/vs/platform/action/common/actionCommonCategories.js';
import { Action2, registerAction2 } from '@/vs/platform/actions/common/actions.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';
import { ServicesAccessor } from '@/vs/platform/instantiation/common/instantiation.js';
import { KeybindingsRegistry, KeybindingWeight } from '@/vs/platform/keybinding/common/keybindingsRegistry.js';

import { BannerFocused } from '@/vs/workbench/common/contextkeys.js';
import { IBannerService } from '@/vs/workbench/services/banner/browser/bannerService.js';
import { IWorkbenchLayoutService, Parts } from '@/vs/workbench/services/layout/browser/layoutService.js';
import { BannerPart } from '@/ui/workbench/parts/banner/bannerPart.js';

registerSingleton(IBannerService, BannerPart, InstantiationType.Eager);

// Keybindings

KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'workbench.banner.focusBanner',
    weight: KeybindingWeight.WorkbenchContrib,
    primary: KeyCode.Escape,
    when: BannerFocused,
    handler: (accessor: ServicesAccessor) => {
        const bannerService = accessor.get(IBannerService);
        bannerService.focus();
    }
});

KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'workbench.banner.focusNextAction',
    weight: KeybindingWeight.WorkbenchContrib,
    primary: KeyCode.RightArrow,
    secondary: [KeyCode.DownArrow],
    when: BannerFocused,
    handler: (accessor: ServicesAccessor) => {
        const bannerService = accessor.get(IBannerService);
        bannerService.focusNextAction();
    }
});

KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'workbench.banner.focusPreviousAction',
    weight: KeybindingWeight.WorkbenchContrib,
    primary: KeyCode.LeftArrow,
    secondary: [KeyCode.UpArrow],
    when: BannerFocused,
    handler: (accessor: ServicesAccessor) => {
        const bannerService = accessor.get(IBannerService);
        bannerService.focusPreviousAction();
    }
});

// Actions

class FocusBannerAction extends Action2 {
    static readonly ID = 'workbench.action.focusBanner';
    static readonly LABEL = localize2('focusBanner', 'Focus Banner');

    constructor() {
        super({ id: FocusBannerAction.ID, title: FocusBannerAction.LABEL, category: Categories.View, f1: true });
    }

    run(accessor: ServicesAccessor): Promise<void> {
        return asPromise(() => {
            const layoutService = accessor.get(IWorkbenchLayoutService);
            layoutService.focusPart(Parts.BANNER_PART);
        });
    }
}

registerAction2(FocusBannerAction);
