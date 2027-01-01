/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@/vs/base/common/codicons.js';
import { localize } from '@/vs/nls.js';
import { IAction } from '@/vs/base/common/actions.js';
import { Emitter, Event } from '@/vs/base/common/event.js';
import { Disposable } from '@/vs/base/common/lifecycle.js';
import {
    getActionBarActions,
    PrimaryAndSecondaryActions
} from '@/ui/base/actions/menuEntryActionViewItem.js';
import { IMenu, IMenuActionOptions, IMenuService, MenuId, MenuRegistry } from '@/vs/platform/actions/common/actions.js';
import { IContextKeyService } from '@/vs/platform/contextkey/common/contextkey.js';

import { IViewDescriptorService, ViewContainer, ViewContainerLocationToString } from '@/vs/workbench/common/views.js';

export const ViewsSubMenu = new MenuId('Views');
MenuRegistry.appendMenuItem(MenuId.ViewContainerTitle, {
    submenu: ViewsSubMenu,
    title: localize('views', 'Views'),
    order: 1
});

export const viewFilterMenu = new MenuId('menu.view.filter');
export const viewFilterSubmenu = new MenuId('submenu.view.filter');
MenuRegistry.appendMenuItem(viewFilterMenu, {
    submenu: viewFilterSubmenu,
    title: localize('more filters', 'More Filters...'),
    group: 'navigation',
    icon: Codicon.filter
});

export interface IViewMenuActionsOptions {
    readonly primaryActionGroups?: string[];
}

export class ViewMenuActions extends Disposable {
    private readonly menu: IMenu;

    private readonly _onDidChange = this._register(new Emitter<void>());
    readonly onDidChange = this._onDidChange.event;

    constructor(
        readonly menuId: MenuId,
        private readonly contextMenuId: MenuId | undefined,
        private readonly options: IMenuActionOptions | undefined,
        private readonly menuActionsOptions: IViewMenuActionsOptions | undefined,
        @IContextKeyService private readonly contextKeyService: IContextKeyService,
        @IMenuService private readonly menuService: IMenuService
    ) {
        super();
        this.menu = this._register(
            menuService.createMenu(menuId, contextKeyService, { emitEventsForSubmenuChanges: true })
        );
        this._register(
            this.menu.onDidChange(() => {
                this.actions = undefined;
                this._onDidChange.fire();
            })
        );
    }

    private actions: PrimaryAndSecondaryActions | undefined;
    private getActions(): PrimaryAndSecondaryActions {
        if (!this.actions) {
            this.actions = getActionBarActions(
                this.menu.getActions(this.options),
                (group) => this.isPrimaryActionGroup(group),
                undefined,
                true
            );
        }
        return this.actions;
    }

    private isPrimaryActionGroup(group: string): boolean {
        if (group === 'navigation') {
            return true;
        }

        if (this.menuActionsOptions?.primaryActionGroups) {
            return this.menuActionsOptions.primaryActionGroups.includes(group);
        }

        return false;
    }

    getPrimaryActions(): IAction[] {
        return this.getActions().primary;
    }

    getSecondaryActions(): IAction[] {
        return this.getActions().secondary;
    }

    getContextMenuActions(): IAction[] {
        if (this.contextMenuId) {
            const menu = this.menuService.getMenuActions(this.contextMenuId, this.contextKeyService, this.options);
            return getActionBarActions(menu).secondary;
        }
        return [];
    }
}

export class ViewContainerMenuActions extends ViewMenuActions {
    constructor(
        element: HTMLElement,
        viewContainer: ViewContainer,
        menuActionsOptions: IViewMenuActionsOptions | undefined,
        @IViewDescriptorService viewDescriptorService: IViewDescriptorService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IMenuService menuService: IMenuService
    ) {
        const scopedContextKeyService = contextKeyService.createScoped(element);
        scopedContextKeyService.createKey('viewContainer', viewContainer.id);
        const viewContainerLocationKey = scopedContextKeyService.createKey(
            'viewContainerLocation',
            ViewContainerLocationToString(viewDescriptorService.getViewContainerLocation(viewContainer)!)
        );
        super(
            MenuId.ViewContainerTitle,
            MenuId.ViewContainerTitleContext,
            { shouldForwardArgs: true, renderShortTitle: true },
            menuActionsOptions,
            scopedContextKeyService,
            menuService
        );
        this._register(scopedContextKeyService);
        this._register(
            Event.filter(
                viewDescriptorService.onDidChangeContainerLocation,
                (e) => e.viewContainer === viewContainer
            )(() =>
                viewContainerLocationKey.set(
                    ViewContainerLocationToString(viewDescriptorService.getViewContainerLocation(viewContainer)!)
                )
            )
        );
    }
}
