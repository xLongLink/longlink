/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '@/vs/workbench/browser/parts/sidebar/media/sidebarpart.css';
import '@/vs/workbench/browser/parts/sidebar/sidebarActions.js';
import { ActionsOrientation } from '@vswork/ui/base/actionbar/actionbar.js';
import { AnchorAlignment } from '@vswork/ui/base/contextview/contextview.js';
import { LayoutPriority } from '@vswork/ui/base/grid/grid.js';
import { HoverPosition } from '@vswork/ui/base/hover/hoverWidget.js';
import { IBoundarySashes } from '@vswork/ui/base/sash/sash.js';
import { Separator } from '@vswork/core/common/actions.js';
import { MutableDisposable } from '@vswork/core/common/lifecycle.js';
import { assertReturnsDefined } from '@vswork/core/common/types.js';
import { localize2 } from '@vswork/core/nls.js';
import { Action2, IMenuService, MenuId, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';
import { contrastBorder } from '@vswork/platform/theme/common/colorRegistry.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';

import { ActiveViewletContext, SidebarFocusContext } from '@/vs/workbench/common/contextkeys.js';
import {
    ACTIVITY_BAR_BADGE_BACKGROUND,
    ACTIVITY_BAR_BADGE_FOREGROUND,
    ACTIVITY_BAR_TOP_ACTIVE_BORDER,
    ACTIVITY_BAR_TOP_DRAG_AND_DROP_BORDER,
    ACTIVITY_BAR_TOP_FOREGROUND,
    ACTIVITY_BAR_TOP_INACTIVE_FOREGROUND,
    SIDE_BAR_BACKGROUND,
    SIDE_BAR_BORDER,
    SIDE_BAR_DRAG_AND_DROP_BACKGROUND,
    SIDE_BAR_FOREGROUND,
    SIDE_BAR_TITLE_BORDER,
    SIDE_BAR_TITLE_FOREGROUND
} from '@/vs/workbench/common/theme.js';
import { IViewDescriptorService, ViewContainerLocation } from '@/vs/workbench/common/views.js';
import { IExtensionService } from '@/vs/workbench/services/extensions/common/extensions.js';
import {
    ActivityBarPosition,
    IWorkbenchLayoutService,
    LayoutSettings,
    Parts,
    Position as SideBarPosition
} from '@/vs/workbench/services/layout/browser/layoutService.js';
import { ToggleActivityBarVisibilityActionId } from '@/vs/workbench/browser/actions/layoutActions.js';
import { Extensions } from '@/vs/workbench/browser/panecomposite.js';
import { ActivityBarCompositeBar, ActivitybarPart } from '@/vs/workbench/browser/parts/activitybar/activitybarPart.js';
import { IPaneCompositeBarOptions } from '@/vs/workbench/browser/parts/paneCompositeBar.js';
import { AbstractPaneCompositePart, CompositeBarPosition } from '@/vs/workbench/browser/parts/paneCompositePart.js';
import { VisibleViewContainersTracker } from '@/vs/workbench/browser/parts/visibleViewContainersTracker.js';

const PRIMARY_SIDE_BAR_SASH_CLASS = 'primary-sidebar-sash';

export class SidebarPart extends AbstractPaneCompositePart {
    static readonly activeViewletSettingsKey = 'workbench.sidebar.activeviewletid';

    //#region IView

    readonly minimumWidth: number = 170;
    readonly maximumWidth: number = Number.POSITIVE_INFINITY;
    readonly minimumHeight: number = 0;
    readonly maximumHeight: number = Number.POSITIVE_INFINITY;
    override get snap(): boolean {
        return true;
    }

    readonly priority: LayoutPriority = LayoutPriority.Low;

    get preferredWidth(): number | undefined {
        const viewlet = this.getActivePaneComposite();

        if (!viewlet) {
            return undefined;
        }

        const width = viewlet.getOptimalWidth();
        if (typeof width !== 'number') {
            return undefined;
        }

        return Math.max(width, 300);
    }

    private readonly activityBarPart = this._register(
        this.instantiationService.createInstance(ActivitybarPart, this.location, this)
    );
    private readonly visibleViewContainersTracker: VisibleViewContainersTracker;
    private readonly primarySideBarSashClassDisposable = this._register(new MutableDisposable());

    //#endregion

    constructor(
        @INotificationService notificationService: INotificationService,
        @IStorageService storageService: IStorageService,
        @IContextMenuService contextMenuService: IContextMenuService,
        @IWorkbenchLayoutService layoutService: IWorkbenchLayoutService,
        @IKeybindingService keybindingService: IKeybindingService,
        @IHoverService hoverService: IHoverService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IThemeService themeService: IThemeService,
        @IViewDescriptorService viewDescriptorService: IViewDescriptorService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IExtensionService extensionService: IExtensionService,
        @IConfigurationService configurationService: IConfigurationService,
        @IMenuService menuService: IMenuService
    ) {
        super(
            Parts.SIDEBAR_PART,
            {
                hasTitle: true,
                trailingSeparator: false,
                borderWidth: () => (this.getColor(SIDE_BAR_BORDER) || this.getColor(contrastBorder) ? 1 : 0)
            },
            SidebarPart.activeViewletSettingsKey,
            ActiveViewletContext.bindTo(contextKeyService),
            SidebarFocusContext.bindTo(contextKeyService),
            'sideBar',
            'viewlet',
            SIDE_BAR_TITLE_FOREGROUND,
            SIDE_BAR_TITLE_BORDER,
            ViewContainerLocation.Sidebar,
            Extensions.Viewlets,
            MenuId.SidebarTitle,
            notificationService,
            storageService,
            contextMenuService,
            layoutService,
            keybindingService,
            hoverService,
            instantiationService,
            themeService,
            viewDescriptorService,
            contextKeyService,
            extensionService,
            menuService,
            configurationService
        );

        // Track visible view containers for auto-hide
        this.visibleViewContainersTracker = this._register(
            instantiationService.createInstance(VisibleViewContainersTracker, ViewContainerLocation.Sidebar)
        );
        this._register(this.visibleViewContainersTracker.onDidChange((e) => this.onDidChangeAutoHideViewContainers(e)));

        this.rememberActivityBarVisiblePosition();
        this._register(
            configurationService.onDidChangeConfiguration((e) => {
                if (e.affectsConfiguration(LayoutSettings.ACTIVITY_BAR_LOCATION)) {
                    this.onDidChangeActivityBarLocation();
                }
                if (e.affectsConfiguration(LayoutSettings.ACTIVITY_BAR_AUTO_HIDE)) {
                    this.onDidChangeActivityBarLocation();
                }
            })
        );

        this.registerActions();
    }

    private onDidChangeAutoHideViewContainers(e: { before: number; after: number }): void {
        // Only update if auto-hide is enabled and composite bar position is top/bottom
        const activityBarPosition = this.configurationService.getValue<ActivityBarPosition>(
            LayoutSettings.ACTIVITY_BAR_LOCATION
        );
        const autoHide = this.configurationService.getValue<boolean>(LayoutSettings.ACTIVITY_BAR_AUTO_HIDE);
        if (
            autoHide &&
            (activityBarPosition === ActivityBarPosition.TOP || activityBarPosition === ActivityBarPosition.BOTTOM)
        ) {
            const visibleBefore = e.before > 1;
            const visibleAfter = e.after > 1;
            if (visibleBefore !== visibleAfter) {
                this.onDidChangeActivityBarLocation();
            }
        }
    }

    private onDidChangeActivityBarLocation(): void {
        this.activityBarPart.hide();

        this.updateCompositeBar();

        const id = this.getActiveComposite()?.getId();
        if (id) {
            this.onTitleAreaUpdate(id);
        }

        if (this.shouldShowActivityBar()) {
            this.activityBarPart.show();
        }

        this.rememberActivityBarVisiblePosition();
    }

    override updateStyles(): void {
        super.updateStyles();

        const container = assertReturnsDefined(this.getContainer());

        container.style.backgroundColor = this.getColor(SIDE_BAR_BACKGROUND) || '';
        container.style.color = this.getColor(SIDE_BAR_FOREGROUND) || '';

        const borderColor = this.getColor(SIDE_BAR_BORDER) || this.getColor(contrastBorder);
        const isPositionLeft = this.layoutService.getSideBarPosition() === SideBarPosition.LEFT;
        container.style.borderRightWidth = borderColor && isPositionLeft ? '1px' : '';
        container.style.borderRightStyle = borderColor && isPositionLeft ? 'solid' : '';
        container.style.borderRightColor = isPositionLeft ? borderColor || '' : '';
        container.style.borderLeftWidth = borderColor && !isPositionLeft ? '1px' : '';
        container.style.borderLeftStyle = borderColor && !isPositionLeft ? 'solid' : '';
        container.style.borderLeftColor = !isPositionLeft ? borderColor || '' : '';
        container.style.outlineColor = this.getColor(SIDE_BAR_DRAG_AND_DROP_BACKGROUND) ?? '';
    }

    override layout(width: number, height: number, top: number, left: number): void {
        if (!this.layoutService.isVisible(Parts.SIDEBAR_PART)) {
            return;
        }

        super.layout(width, height, top, left);
    }

    override setBoundarySashes(sashes: IBoundarySashes): void {
        super.setBoundarySashes?.(sashes);

        this.primarySideBarSashClassDisposable.clear();
        const primarySideBarSash =
            this.layoutService.getSideBarPosition() === SideBarPosition.LEFT ? sashes.right : sashes.left;
        this.primarySideBarSashClassDisposable.value = primarySideBarSash?.addClass(PRIMARY_SIDE_BAR_SASH_CLASS);
    }

    protected override getTitleAreaDropDownAnchorAlignment(): AnchorAlignment {
        return this.layoutService.getSideBarPosition() === SideBarPosition.LEFT
            ? AnchorAlignment.LEFT
            : AnchorAlignment.RIGHT;
    }

    protected override createCompositeBar(): ActivityBarCompositeBar {
        return this.instantiationService.createInstance(
            ActivityBarCompositeBar,
            ViewContainerLocation.Sidebar,
            this.getCompositeBarOptions(),
            this.partId,
            this,
            undefined
        );
    }

    protected getCompositeBarOptions(): IPaneCompositeBarOptions {
        return {
            partContainerClass: 'sidebar',
            pinnedViewContainersKey: ActivitybarPart.pinnedViewContainersKey,
            placeholderViewContainersKey: ActivitybarPart.placeholderViewContainersKey,
            viewContainersWorkspaceStateKey: ActivitybarPart.viewContainersWorkspaceStateKey,
            icon: true,
            orientation: ActionsOrientation.HORIZONTAL,
            recomputeSizes: true,
            activityHoverOptions: {
                position: () =>
                    this.getCompositeBarPosition() === CompositeBarPosition.BOTTOM
                        ? HoverPosition.ABOVE
                        : HoverPosition.BELOW
            },
            fillExtraContextMenuActions: (actions) => {
                if (this.getCompositeBarPosition() === CompositeBarPosition.TITLE) {
                    const viewsSubmenuAction = this.getViewsSubmenuAction();
                    if (viewsSubmenuAction) {
                        actions.push(new Separator());
                        actions.push(viewsSubmenuAction);
                    }
                }
            },
            compositeSize: 0,
            iconSize: 16,
            overflowActionSize: 30,
            colors: (theme) => ({
                activeBackgroundColor: theme.getColor(SIDE_BAR_BACKGROUND),
                inactiveBackgroundColor: theme.getColor(SIDE_BAR_BACKGROUND),
                activeBorderBottomColor: theme.getColor(ACTIVITY_BAR_TOP_ACTIVE_BORDER),
                activeForegroundColor: theme.getColor(ACTIVITY_BAR_TOP_FOREGROUND),
                inactiveForegroundColor: theme.getColor(ACTIVITY_BAR_TOP_INACTIVE_FOREGROUND),
                badgeBackground: theme.getColor(ACTIVITY_BAR_BADGE_BACKGROUND),
                badgeForeground: theme.getColor(ACTIVITY_BAR_BADGE_FOREGROUND),
                dragAndDropBorder: theme.getColor(ACTIVITY_BAR_TOP_DRAG_AND_DROP_BORDER)
            }),
            compact: true
        };
    }

    protected shouldShowCompositeBar(): boolean {
        const activityBarPosition = this.configurationService.getValue<ActivityBarPosition>(
            LayoutSettings.ACTIVITY_BAR_LOCATION
        );
        if (activityBarPosition !== ActivityBarPosition.TOP && activityBarPosition !== ActivityBarPosition.BOTTOM) {
            return false;
        }

        // Check if auto-hide is enabled and there's only one visible view container
        const autoHide = this.configurationService.getValue<boolean>(LayoutSettings.ACTIVITY_BAR_AUTO_HIDE);
        if (autoHide) {
            // Use visible composite count from the composite bar if available (considers pinned state),
            // otherwise fall back to the tracker's count (based on active view descriptors).
            // Note: We access paneCompositeBar directly to avoid circular calls with getVisiblePaneCompositeIds()
            const visibleCount = this.visibleViewContainersTracker.visibleCount;
            if (visibleCount <= 1) {
                return false;
            }
        }

        return true;
    }

    private shouldShowActivityBar(): boolean {
        if (this.shouldShowCompositeBar()) {
            return false;
        }

        return this.configurationService.getValue(LayoutSettings.ACTIVITY_BAR_LOCATION) !== ActivityBarPosition.HIDDEN;
    }

    protected getCompositeBarPosition(): CompositeBarPosition {
        const activityBarPosition = this.configurationService.getValue<ActivityBarPosition>(
            LayoutSettings.ACTIVITY_BAR_LOCATION
        );
        switch (activityBarPosition) {
            case ActivityBarPosition.TOP:
                return CompositeBarPosition.TOP;
            case ActivityBarPosition.BOTTOM:
                return CompositeBarPosition.BOTTOM;
            case ActivityBarPosition.HIDDEN:
            case ActivityBarPosition.DEFAULT: // noop
            default:
                return CompositeBarPosition.TITLE;
        }
    }

    private rememberActivityBarVisiblePosition(): void {
        const activityBarPosition = this.configurationService.getValue<string>(LayoutSettings.ACTIVITY_BAR_LOCATION);
        if (activityBarPosition !== ActivityBarPosition.HIDDEN) {
            this.storageService.store(
                LayoutSettings.ACTIVITY_BAR_LOCATION,
                activityBarPosition,
                StorageScope.PROFILE,
                StorageTarget.USER
            );
        }
    }

    private getRememberedActivityBarVisiblePosition(): ActivityBarPosition {
        const activityBarPosition = this.storageService.get(LayoutSettings.ACTIVITY_BAR_LOCATION, StorageScope.PROFILE);
        switch (activityBarPosition) {
            case ActivityBarPosition.TOP:
                return ActivityBarPosition.TOP;
            case ActivityBarPosition.BOTTOM:
                return ActivityBarPosition.BOTTOM;
            default:
                return ActivityBarPosition.DEFAULT;
        }
    }

    override getPinnedPaneCompositeIds(): string[] {
        return this.shouldShowCompositeBar()
            ? super.getPinnedPaneCompositeIds()
            : this.activityBarPart.getPinnedPaneCompositeIds();
    }

    override getVisiblePaneCompositeIds(): string[] {
        return this.shouldShowCompositeBar()
            ? super.getVisiblePaneCompositeIds()
            : this.activityBarPart.getVisiblePaneCompositeIds();
    }

    override getPaneCompositeIds(): string[] {
        return this.shouldShowCompositeBar() ? super.getPaneCompositeIds() : this.activityBarPart.getPaneCompositeIds();
    }

    async focusActivityBar(): Promise<void> {
        if (this.configurationService.getValue(LayoutSettings.ACTIVITY_BAR_LOCATION) === ActivityBarPosition.HIDDEN) {
            await this.configurationService.updateValue(
                LayoutSettings.ACTIVITY_BAR_LOCATION,
                this.getRememberedActivityBarVisiblePosition()
            );

            this.onDidChangeActivityBarLocation();
        }

        if (this.shouldShowCompositeBar()) {
            this.focusCompositeBar();
        } else {
            if (!this.layoutService.isVisible(Parts.ACTIVITYBAR_PART)) {
                this.layoutService.setPartHidden(false, Parts.ACTIVITYBAR_PART);
            }

            this.activityBarPart.show(true);
        }
    }

    private registerActions(): void {
        const { configurationService } = this;
        const getVisiblePosition = () => this.getRememberedActivityBarVisiblePosition();
        this._register(
            registerAction2(
                class extends Action2 {
                    constructor() {
                        super({
                            id: ToggleActivityBarVisibilityActionId,
                            title: localize2('toggleActivityBar', 'Toggle Activity Bar Visibility')
                        });
                    }
                    run(): Promise<void> {
                        const value =
                            configurationService.getValue(LayoutSettings.ACTIVITY_BAR_LOCATION) ===
                            ActivityBarPosition.HIDDEN
                                ? getVisiblePosition()
                                : ActivityBarPosition.HIDDEN;
                        return configurationService.updateValue(LayoutSettings.ACTIVITY_BAR_LOCATION, value);
                    }
                }
            )
        );
    }

    toJSON(): object {
        return { type: Parts.SIDEBAR_PART };
    }
}
