/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { SwitchCompositeViewAction } from '@/ui/workbench/parts/compositeBarActions.js';
import { asPromise } from '@/vs/base/common/async.js';
import { onUnexpectedError } from '@/vs/base/common/errors.js';
import { localize, localize2 } from '@/vs/nls.js';
import { Categories } from '@/vs/platform/action/common/actionCommonCategories.js';
import { Action2, MenuId, MenuRegistry, registerAction2 } from '@/vs/platform/actions/common/actions.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { ContextKeyExpr } from '@/vs/platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '@/vs/platform/instantiation/common/instantiation.js';
import { IsSessionsWindowContext } from '@/vs/workbench/common/contextkeys.js';
import { ViewContainerLocation, ViewContainerLocationToString } from '@/vs/workbench/common/views.js';
import {
    ActivityBarPosition,
    IWorkbenchLayoutService,
    LayoutSettings,
    Parts
} from '@/vs/workbench/services/layout/browser/layoutService.js';

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'workbench.action.activityBarLocation.default',
                title: {
                    ...localize2('positionActivityBarDefault', 'Move Activity Bar to Side'),
                    mnemonicTitle: localize(
                        { key: 'miDefaultActivityBar', comment: ['&& denotes a mnemonic'] },
                        '&&Default'
                    )
                },
                shortTitle: localize('default', 'Default'),
                category: Categories.View,
                toggled: ContextKeyExpr.equals(
                    `config.${LayoutSettings.ACTIVITY_BAR_LOCATION}`,
                    ActivityBarPosition.DEFAULT
                ),
                menu: [
                    { id: MenuId.ActivityBarPositionMenu, order: 1 },
                    {
                        id: MenuId.CommandPalette,
                        when: ContextKeyExpr.and(
                            ContextKeyExpr.notEquals(
                                `config.${LayoutSettings.ACTIVITY_BAR_LOCATION}`,
                                ActivityBarPosition.DEFAULT
                            ),
                            IsSessionsWindowContext.negate()
                        )
                    }
                ]
            });
        }
        run(accessor: ServicesAccessor): void {
            const configurationService = accessor.get(IConfigurationService);
            configurationService
                .updateValue(LayoutSettings.ACTIVITY_BAR_LOCATION, ActivityBarPosition.DEFAULT)
                ?.catch(onUnexpectedError);
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'workbench.action.activityBarLocation.top',
                title: {
                    ...localize2('positionActivityBarTop', 'Move Activity Bar to Top'),
                    mnemonicTitle: localize({ key: 'miTopActivityBar', comment: ['&& denotes a mnemonic'] }, '&&Top')
                },
                shortTitle: localize('top', 'Top'),
                category: Categories.View,
                toggled: ContextKeyExpr.equals(
                    `config.${LayoutSettings.ACTIVITY_BAR_LOCATION}`,
                    ActivityBarPosition.TOP
                ),
                menu: [
                    { id: MenuId.ActivityBarPositionMenu, order: 2 },
                    {
                        id: MenuId.CommandPalette,
                        when: ContextKeyExpr.and(
                            ContextKeyExpr.notEquals(
                                `config.${LayoutSettings.ACTIVITY_BAR_LOCATION}`,
                                ActivityBarPosition.TOP
                            ),
                            IsSessionsWindowContext.negate()
                        )
                    }
                ]
            });
        }
        run(accessor: ServicesAccessor): void {
            const configurationService = accessor.get(IConfigurationService);
            configurationService
                .updateValue(LayoutSettings.ACTIVITY_BAR_LOCATION, ActivityBarPosition.TOP)
                ?.catch(onUnexpectedError);
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'workbench.action.activityBarLocation.bottom',
                title: {
                    ...localize2('positionActivityBarBottom', 'Move Activity Bar to Bottom'),
                    mnemonicTitle: localize(
                        { key: 'miBottomActivityBar', comment: ['&& denotes a mnemonic'] },
                        '&&Bottom'
                    )
                },
                shortTitle: localize('bottom', 'Bottom'),
                category: Categories.View,
                toggled: ContextKeyExpr.equals(
                    `config.${LayoutSettings.ACTIVITY_BAR_LOCATION}`,
                    ActivityBarPosition.BOTTOM
                ),
                menu: [
                    { id: MenuId.ActivityBarPositionMenu, order: 3 },
                    {
                        id: MenuId.CommandPalette,
                        when: ContextKeyExpr.and(
                            ContextKeyExpr.notEquals(
                                `config.${LayoutSettings.ACTIVITY_BAR_LOCATION}`,
                                ActivityBarPosition.BOTTOM
                            ),
                            IsSessionsWindowContext.negate()
                        )
                    }
                ]
            });
        }
        run(accessor: ServicesAccessor): void {
            const configurationService = accessor.get(IConfigurationService);
            configurationService
                .updateValue(LayoutSettings.ACTIVITY_BAR_LOCATION, ActivityBarPosition.BOTTOM)
                ?.catch(onUnexpectedError);
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'workbench.action.activityBarLocation.hide',
                title: {
                    ...localize2('hideActivityBar', 'Hide Activity Bar'),
                    mnemonicTitle: localize(
                        { key: 'miHideActivityBar', comment: ['&& denotes a mnemonic'] },
                        '&&Hidden'
                    )
                },
                shortTitle: localize('hide', 'Hidden'),
                category: Categories.View,
                toggled: ContextKeyExpr.equals(
                    `config.${LayoutSettings.ACTIVITY_BAR_LOCATION}`,
                    ActivityBarPosition.HIDDEN
                ),
                menu: [
                    { id: MenuId.ActivityBarPositionMenu, order: 4 },
                    {
                        id: MenuId.CommandPalette,
                        when: ContextKeyExpr.and(
                            ContextKeyExpr.notEquals(
                                `config.${LayoutSettings.ACTIVITY_BAR_LOCATION}`,
                                ActivityBarPosition.HIDDEN
                            ),
                            IsSessionsWindowContext.negate()
                        )
                    }
                ]
            });
        }
        run(accessor: ServicesAccessor): void {
            const configurationService = accessor.get(IConfigurationService);
            configurationService
                .updateValue(LayoutSettings.ACTIVITY_BAR_LOCATION, ActivityBarPosition.HIDDEN)
                ?.catch(onUnexpectedError);
        }
    }
);

MenuRegistry.appendMenuItem(MenuId.MenubarAppearanceMenu, {
    submenu: MenuId.ActivityBarPositionMenu,
    title: localize('positionActivituBar', 'Activity Bar Position'),
    group: '3_workbench_layout_move',
    order: 2,
    when: IsSessionsWindowContext.negate()
});

MenuRegistry.appendMenuItem(MenuId.ViewContainerTitleContext, {
    submenu: MenuId.ActivityBarPositionMenu,
    title: localize('positionActivituBar', 'Activity Bar Position'),
    when: ContextKeyExpr.or(
        ContextKeyExpr.equals('viewContainerLocation', ViewContainerLocationToString(ViewContainerLocation.Sidebar)),
        ContextKeyExpr.equals(
            'viewContainerLocation',
            ViewContainerLocationToString(ViewContainerLocation.AuxiliaryBar)
        )
    ),
    group: '3_workbench_layout_move',
    order: 1
});

registerAction2(
    class extends SwitchCompositeViewAction {
        constructor() {
            super(
                {
                    id: 'workbench.action.previousSideBarView',
                    title: localize2('previousSideBarView', 'Previous Primary Side Bar View'),
                    category: Categories.View,
                    f1: true
                },
                ViewContainerLocation.Sidebar,
                -1
            );
        }
    }
);

registerAction2(
    class extends SwitchCompositeViewAction {
        constructor() {
            super(
                {
                    id: 'workbench.action.nextSideBarView',
                    title: localize2('nextSideBarView', 'Next Primary Side Bar View'),
                    category: Categories.View,
                    f1: true
                },
                ViewContainerLocation.Sidebar,
                1
            );
        }
    }
);

registerAction2(
    class FocusActivityBarAction extends Action2 {
        constructor() {
            super({
                id: 'workbench.action.focusActivityBar',
                title: localize2('focusActivityBar', 'Focus Activity Bar'),
                category: Categories.View,
                f1: true
            });
        }

        run(accessor: ServicesAccessor): Promise<void> {
            return asPromise(() => {
                const layoutService = accessor.get(IWorkbenchLayoutService);
                layoutService.focusPart(Parts.ACTIVITYBAR_PART);
            });
        }
    }
);
