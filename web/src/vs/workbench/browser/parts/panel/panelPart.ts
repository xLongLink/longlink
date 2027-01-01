/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '@/vs/workbench/browser/parts/panel/media/panelpart.css';
import { Dimension } from '@vswork/core/browser/dom.js';
import { ActionsOrientation } from '@vswork/ui/base/actionbar/actionbar.js';
import { HoverPosition } from '@vswork/ui/base/hover/hoverWidget.js';
import { IAction, Separator, SubmenuAction, toAction } from '@vswork/core/common/actions.js';
import { assertReturnsDefined } from '@vswork/core/common/types.js';
import { localize } from '@vswork/core/nls.js';
import { getContextMenuActions } from '@vswork/platform/actions/browser/menuEntryActionViewItem.js';
import { IMenuService, MenuId } from '@vswork/platform/actions/common/actions.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { contrastBorder } from '@vswork/platform/theme/common/colorRegistry.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';

import { ActivePanelContext, PanelFocusContext } from '@/vs/workbench/common/contextkeys.js';
import {
    PANEL_ACTIVE_TITLE_BORDER,
    PANEL_ACTIVE_TITLE_FOREGROUND,
    PANEL_BACKGROUND,
    PANEL_BORDER,
    PANEL_DRAG_AND_DROP_BORDER,
    PANEL_INACTIVE_TITLE_FOREGROUND,
    PANEL_TITLE_BADGE_BACKGROUND,
    PANEL_TITLE_BADGE_FOREGROUND,
    PANEL_TITLE_BORDER
} from '@/vs/workbench/common/theme.js';
import { IViewDescriptorService, ViewContainerLocation } from '@/vs/workbench/common/views.js';
import { IExtensionService } from '@/vs/workbench/services/extensions/common/extensions.js';
import { IWorkbenchLayoutService, Parts, Position } from '@/vs/workbench/services/layout/browser/layoutService.js';
import { Extensions } from '@/vs/workbench/browser/panecomposite.js';
import { IPaneCompositeBarOptions } from '@/vs/workbench/browser/parts/paneCompositeBar.js';
import { AbstractPaneCompositePart, CompositeBarPosition } from '@/vs/workbench/browser/parts/paneCompositePart.js';
import { TogglePanelAction } from '@/vs/workbench/browser/parts/panel/panelActions.js';

export class PanelPart extends AbstractPaneCompositePart {
    //#region IView

    readonly minimumWidth: number = 300;
    readonly maximumWidth: number = Number.POSITIVE_INFINITY;
    readonly minimumHeight: number = 77;
    readonly maximumHeight: number = Number.POSITIVE_INFINITY;

    get preferredHeight(): number | undefined {
        // Don't worry about titlebar or statusbar visibility
        // The difference is minimal and keeps this function clean
        return this.layoutService.mainContainerDimension.height * 0.4;
    }

    get preferredWidth(): number | undefined {
        const activeComposite = this.getActivePaneComposite();

        if (!activeComposite) {
            return undefined;
        }

        const width = activeComposite.getOptimalWidth();
        if (typeof width !== 'number') {
            return undefined;
        }

        return Math.max(width, 300);
    }

    //#endregion

    static readonly activePanelSettingsKey = 'workbench.panelpart.activepanelid';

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
        @ICommandService private commandService: ICommandService,
        @IMenuService menuService: IMenuService,
        @IConfigurationService configurationService: IConfigurationService
    ) {
        super(
            Parts.PANEL_PART,
            { hasTitle: true, trailingSeparator: true },
            PanelPart.activePanelSettingsKey,
            ActivePanelContext.bindTo(contextKeyService),
            PanelFocusContext.bindTo(contextKeyService),
            'panel',
            'panel',
            undefined,
            PANEL_TITLE_BORDER,
            ViewContainerLocation.Panel,
            Extensions.Panels,
            MenuId.PanelTitle,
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

        this._register(
            this.configurationService.onDidChangeConfiguration((e) => {
                if (e.affectsConfiguration('workbench.panel.showLabels')) {
                    this.updateCompositeBar(true);
                }
            })
        );
    }

    override updateStyles(): void {
        super.updateStyles();

        const container = assertReturnsDefined(this.getContainer());
        container.style.backgroundColor = this.getColor(PANEL_BACKGROUND) || '';
        const borderColor = this.getColor(PANEL_BORDER) || this.getColor(contrastBorder) || '';
        container.style.borderLeftColor = borderColor;
        container.style.borderRightColor = borderColor;
        container.style.borderBottomColor = borderColor;

        if (this.titleArea) {
            this.titleArea.style.borderTopColor = this.getColor(PANEL_BORDER) || this.getColor(contrastBorder) || '';
        }
    }

    protected getCompositeBarOptions(): IPaneCompositeBarOptions {
        return {
            partContainerClass: 'panel',
            pinnedViewContainersKey: 'workbench.panel.pinnedPanels',
            placeholderViewContainersKey: 'workbench.panel.placeholderPanels',
            viewContainersWorkspaceStateKey: 'workbench.panel.viewContainersWorkspaceState',
            icon: this.configurationService.getValue('workbench.panel.showLabels') === false,
            orientation: ActionsOrientation.HORIZONTAL,
            recomputeSizes: true,
            activityHoverOptions: {
                position: () =>
                    this.layoutService.getPanelPosition() === Position.BOTTOM && !this.layoutService.isPanelMaximized()
                        ? HoverPosition.ABOVE
                        : HoverPosition.BELOW
            },
            fillExtraContextMenuActions: (actions) => this.fillExtraContextMenuActions(actions),
            compositeSize: 0,
            iconSize: 16,
            compact: true, // Only applies to icons, not labels
            overflowActionSize: 44,
            colors: (theme) => ({
                activeBackgroundColor: theme.getColor(PANEL_BACKGROUND), // Background color for overflow action
                inactiveBackgroundColor: theme.getColor(PANEL_BACKGROUND), // Background color for overflow action
                activeBorderBottomColor: theme.getColor(PANEL_ACTIVE_TITLE_BORDER),
                activeForegroundColor: theme.getColor(PANEL_ACTIVE_TITLE_FOREGROUND),
                inactiveForegroundColor: theme.getColor(PANEL_INACTIVE_TITLE_FOREGROUND),
                badgeBackground: theme.getColor(PANEL_TITLE_BADGE_BACKGROUND),
                badgeForeground: theme.getColor(PANEL_TITLE_BADGE_FOREGROUND),
                dragAndDropBorder: theme.getColor(PANEL_DRAG_AND_DROP_BORDER)
            })
        };
    }

    private fillExtraContextMenuActions(actions: IAction[]): void {
        if (this.getCompositeBarPosition() === CompositeBarPosition.TITLE) {
            const viewsSubmenuAction = this.getViewsSubmenuAction();
            if (viewsSubmenuAction) {
                actions.push(new Separator());
                actions.push(viewsSubmenuAction);
            }
        }

        const panelPositionMenu = this.menuService.getMenuActions(MenuId.PanelPositionMenu, this.contextKeyService, {
            shouldForwardArgs: true
        });
        const panelAlignMenu = this.menuService.getMenuActions(MenuId.PanelAlignmentMenu, this.contextKeyService, {
            shouldForwardArgs: true
        });
        const positionActions = getContextMenuActions(panelPositionMenu).secondary;
        const alignActions = getContextMenuActions(panelAlignMenu).secondary;

        const panelShowLabels = this.configurationService.getValue<boolean | undefined>('workbench.panel.showLabels');
        const toggleShowLabelsAction = toAction({
            id: 'workbench.action.panel.toggleShowLabels',
            label: panelShowLabels ? localize('showIcons', 'Show Icons') : localize('showLabels', 'Show Labels'),
            run: () => this.configurationService.updateValue('workbench.panel.showLabels', !panelShowLabels)
        });

        actions.push(
            ...[
                new Separator(),
                new SubmenuAction(
                    'workbench.action.panel.position',
                    localize('panel position', 'Panel Position'),
                    positionActions
                ),
                new SubmenuAction('workbench.action.panel.align', localize('align panel', 'Align Panel'), alignActions),
                toggleShowLabelsAction,
                toAction({
                    id: TogglePanelAction.ID,
                    label: localize('hidePanel', 'Hide Panel'),
                    run: () => this.commandService.executeCommand(TogglePanelAction.ID)
                })
            ]
        );
    }

    override layout(width: number, height: number, top: number, left: number): void {
        let dimensions = new Dimension(width, height);
        if (!this.layoutService.isFloatingPanelsEnabled()) {
            switch (this.layoutService.getPanelPosition()) {
                case Position.RIGHT:
                    dimensions = new Dimension(width - 1, height); // Take into account the 1px border when layouting
                    break;
                case Position.TOP:
                    dimensions = new Dimension(width, height - 1); // Take into account the 1px border when layouting
                    break;
            }
        }

        // Layout contents
        super.layout(dimensions.width, dimensions.height, top, left);
    }

    protected override shouldShowCompositeBar(): boolean {
        return true;
    }

    protected getCompositeBarPosition(): CompositeBarPosition {
        return CompositeBarPosition.TITLE;
    }

    toJSON(): object {
        return { type: Parts.PANEL_PART };
    }
}
