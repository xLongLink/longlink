/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Dimension } from '@vswork/core/browser/dom.js';
import { IActionViewItem } from '@vswork/ui/base/actionbar/actionbar.js';
import { IBaseActionViewItemOptions } from '@vswork/ui/base/actionbar/actionViewItems.js';
import { IBoundarySashes } from '@vswork/ui/base/sash/sash.js';
import { IAction, Separator } from '@vswork/core/common/actions.js';
import { URI } from '@vswork/core/common/uri.js';
import { MenuId, SubmenuItemAction } from '@vswork/platform/actions/common/actions.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import {
    BrandedService,
    IConstructorSignature,
    IInstantiationService
} from '@vswork/platform/instantiation/common/instantiation.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { IPaneComposite } from '@/vs/workbench/common/panecomposite.js';
import { IView } from '@/vs/workbench/common/views.js';
import { IExtensionService } from '@/vs/workbench/services/extensions/common/extensions.js';
import { Composite, CompositeDescriptor, CompositeRegistry } from '@/vs/workbench/browser/composite.js';
import { VIEWPANE_FILTER_ACTION } from '@/vs/workbench/browser/parts/views/viewPane.js';
import { ViewPaneContainer, ViewsSubMenu } from '@/vs/workbench/browser/parts/views/viewPaneContainer.js';

export abstract class PaneComposite<MementoType extends object = object>
    extends Composite<MementoType>
    implements IPaneComposite
{
    private viewPaneContainer?: ViewPaneContainer;

    constructor(
        id: string,
        @ITelemetryService telemetryService: ITelemetryService,
        @IStorageService protected storageService: IStorageService,
        @IInstantiationService
        protected instantiationService: IInstantiationService,
        @IThemeService themeService: IThemeService,
        @IContextMenuService protected contextMenuService: IContextMenuService,
        @IExtensionService protected extensionService: IExtensionService,
        @IWorkspaceContextService
        protected contextService: IWorkspaceContextService
    ) {
        super(id, telemetryService, themeService, storageService);
    }

    override create(parent: HTMLElement): void {
        super.create(parent);
        this.viewPaneContainer = this._register(this.createViewPaneContainer(parent));
        this._register(this.viewPaneContainer.onTitleAreaUpdate(() => this.updateTitleArea()));
        this.viewPaneContainer.create(parent);
    }

    override setVisible(visible: boolean): void {
        super.setVisible(visible);
        this.viewPaneContainer?.setVisible(visible);
    }

    layout(dimension: Dimension): void {
        this.viewPaneContainer?.layout(dimension);
    }

    setBoundarySashes(sashes: IBoundarySashes): void {
        this.viewPaneContainer?.setBoundarySashes(sashes);
    }

    getOptimalWidth(): number {
        return this.viewPaneContainer?.getOptimalWidth() ?? 0;
    }

    openView<T extends IView>(id: string, focus?: boolean): T | undefined {
        return this.viewPaneContainer?.openView(id, focus) as T;
    }

    getViewPaneContainer(): ViewPaneContainer | undefined {
        return this.viewPaneContainer;
    }

    override getActionsContext(): unknown {
        return this.getViewPaneContainer()?.getActionsContext();
    }

    override getContextMenuActions(): readonly IAction[] {
        return this.viewPaneContainer?.menuActions?.getContextMenuActions() ?? [];
    }

    override getMenuIds(): MenuId[] {
        const result: MenuId[] = [];
        if (this.viewPaneContainer?.menuActions) {
            result.push(this.viewPaneContainer.menuActions.menuId);
            if (this.viewPaneContainer.isViewMergedWithContainer()) {
                result.push(this.viewPaneContainer.panes[0].menuActions.menuId);
            }
        }
        return result;
    }

    override getActions(): readonly IAction[] {
        const result = [];
        if (this.viewPaneContainer?.menuActions) {
            result.push(...this.viewPaneContainer.menuActions.getPrimaryActions());
            if (this.viewPaneContainer.isViewMergedWithContainer()) {
                const viewPane = this.viewPaneContainer.panes[0];
                if (viewPane.shouldShowFilterInHeader()) {
                    result.push(VIEWPANE_FILTER_ACTION);
                }
                result.push(...viewPane.menuActions.getPrimaryActions());
            }
        }
        return result;
    }

    override getSecondaryActions(): readonly IAction[] {
        if (!this.viewPaneContainer?.menuActions) {
            return [];
        }

        const viewPaneActions = this.viewPaneContainer.isViewMergedWithContainer()
            ? this.viewPaneContainer.panes[0].menuActions.getSecondaryActions()
            : [];
        let menuActions = this.viewPaneContainer.menuActions.getSecondaryActions();

        const viewsSubmenuActionIndex = menuActions.findIndex(
            (action) => action instanceof SubmenuItemAction && action.item.submenu === ViewsSubMenu
        );
        if (viewsSubmenuActionIndex !== -1) {
            const viewsSubmenuAction = <SubmenuItemAction>menuActions[viewsSubmenuActionIndex];
            if (viewsSubmenuAction.actions.some(({ enabled }) => enabled)) {
                if (menuActions.length === 1 && viewPaneActions.length === 0) {
                    menuActions = viewsSubmenuAction.actions.slice();
                } else if (viewsSubmenuActionIndex !== 0) {
                    menuActions = [
                        viewsSubmenuAction,
                        ...menuActions.slice(0, viewsSubmenuActionIndex),
                        ...menuActions.slice(viewsSubmenuActionIndex + 1)
                    ];
                }
            } else {
                // Remove views submenu if none of the actions are enabled
                menuActions.splice(viewsSubmenuActionIndex, 1);
            }
        }

        if (menuActions.length && viewPaneActions.length) {
            return [...menuActions, new Separator(), ...viewPaneActions];
        }

        return menuActions.length ? menuActions : viewPaneActions;
    }

    override getActionViewItem(action: IAction, options: IBaseActionViewItemOptions): IActionViewItem | undefined {
        return this.viewPaneContainer?.getActionViewItem(action, options);
    }

    override getTitle(): string {
        return this.viewPaneContainer?.getTitle() ?? '';
    }

    override focus(): void {
        super.focus();
        this.viewPaneContainer?.focus();
    }

    protected abstract createViewPaneContainer(parent: HTMLElement): ViewPaneContainer;
}

/**
 * A Pane Composite descriptor is a lightweight descriptor of a Pane Composite in the workbench.
 */
export class PaneCompositeDescriptor extends CompositeDescriptor<PaneComposite> {
    static create<Services extends BrandedService[]>(
        ctor: { new (...services: Services): PaneComposite },
        id: string,
        name: string,
        cssClass?: string,
        order?: number,
        requestedIndex?: number,
        iconUrl?: URI
    ): PaneCompositeDescriptor {
        return new PaneCompositeDescriptor(
            ctor as IConstructorSignature<PaneComposite>,
            id,
            name,
            cssClass,
            order,
            requestedIndex,
            iconUrl
        );
    }

    private constructor(
        ctor: IConstructorSignature<PaneComposite>,
        id: string,
        name: string,
        cssClass?: string,
        order?: number,
        requestedIndex?: number,
        readonly iconUrl?: URI
    ) {
        super(ctor, id, name, cssClass, order, requestedIndex);
    }
}

export const Extensions = {
    Viewlets: 'workbench.contributions.viewlets',
    Panels: 'workbench.contributions.panels',
    Auxiliary: 'workbench.contributions.auxiliary'
};

export class PaneCompositeRegistry extends CompositeRegistry<PaneComposite> {
    /**
     * Registers a viewlet to the platform.
     */
    registerPaneComposite(descriptor: PaneCompositeDescriptor): void {
        super.registerComposite(descriptor);
    }

    /**
     * Deregisters a viewlet to the platform.
     */
    deregisterPaneComposite(id: string): void {
        super.deregisterComposite(id);
    }

    /**
     * Returns the viewlet descriptor for the given id or null if none.
     */
    getPaneComposite(id: string): PaneCompositeDescriptor {
        return this.getComposite(id) as PaneCompositeDescriptor;
    }

    /**
     * Returns an array of registered viewlets known to the platform.
     */
    getPaneComposites(): PaneCompositeDescriptor[] {
        return this.getComposites();
    }
}

Registry.add(Extensions.Viewlets, new PaneCompositeRegistry());
Registry.add(Extensions.Panels, new PaneCompositeRegistry());
Registry.add(Extensions.Auxiliary, new PaneCompositeRegistry());
