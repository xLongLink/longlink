/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getActiveWindow } from '@vswork/core/browser/dom.js';
import { Direction } from '@vswork/ui/base/grid/grid.js';
import { isAuxiliaryWindow } from '@vswork/core/browser/window.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { localize2 } from '@vswork/core/nls.js';
import { Categories } from '@vswork/platform/action/common/actionCommonCategories.js';
import { Action2, IAction2Options, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { ContextKeyExpression, IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';

import { IComposite } from '@/vs/workbench/common/composite.js';
import { IPaneComposite } from '@/vs/workbench/common/panecomposite.js';
import { ViewContainerLocation } from '@/vs/workbench/common/views.js';
import {
    GroupDirection,
    GroupLocation,
    IEditorGroupsService,
    IFindGroupScope
} from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { IWorkbenchLayoutService, Parts } from '@/vs/workbench/services/layout/browser/layoutService.js';
import { IPaneCompositePartService } from '@/vs/workbench/services/panecomposite/browser/panecomposite.js';

export const NAVIGATE_VIEW_COMMANDS = {
    left: 'workbench.action.navigateLeft',
    right: 'workbench.action.navigateRight',
    up: 'workbench.action.navigateUp',
    down: 'workbench.action.navigateDown'
} as const;

interface IViewNavigationCommand {
    readonly direction: Direction;
    readonly commandId: string;
    readonly when: ContextKeyExpression;
}

const viewNavigationCommands: IViewNavigationCommand[] = [];

export function registerViewNavigationCommand(
    direction: Direction,
    commandId: string,
    when: ContextKeyExpression
): IDisposable {
    const command = { direction, commandId, when };
    viewNavigationCommands.unshift(command);
    return toDisposable(() => {
        const index = viewNavigationCommands.indexOf(command);
        if (index !== -1) {
            viewNavigationCommands.splice(index, 1);
        }
    });
}

abstract class BaseNavigationAction extends Action2 {
    constructor(
        options: IAction2Options,
        protected direction: Direction
    ) {
        super(options);
    }

    run(accessor: ServicesAccessor): void | Promise<unknown> {
        const contextKeyService = accessor.get(IContextKeyService);
        const viewNavigationCommand = viewNavigationCommands.find(
            (command) => command.direction === this.direction && contextKeyService.contextMatchesRules(command.when)
        );
        if (viewNavigationCommand) {
            return accessor.get(ICommandService).executeCommand(viewNavigationCommand.commandId);
        }

        const layoutService = accessor.get(IWorkbenchLayoutService);
        const editorGroupService = accessor.get(IEditorGroupsService);
        const paneCompositeService = accessor.get(IPaneCompositePartService);

        const isEditorFocus = layoutService.hasFocus(Parts.EDITOR_PART);
        const isPanelFocus = layoutService.hasFocus(Parts.PANEL_PART);
        const isSidebarFocus = layoutService.hasFocus(Parts.SIDEBAR_PART);
        const isAuxiliaryBarFocus = layoutService.hasFocus(Parts.AUXILIARYBAR_PART);

        let neighborPart: Parts | undefined;
        if (isEditorFocus) {
            const didNavigate = this.navigateAcrossEditorGroup(
                this.toGroupDirection(this.direction),
                editorGroupService
            );
            if (didNavigate) {
                return;
            }

            neighborPart = layoutService.getVisibleNeighborPart(Parts.EDITOR_PART, this.direction);
        }

        if (isPanelFocus) {
            neighborPart = layoutService.getVisibleNeighborPart(Parts.PANEL_PART, this.direction);
        }

        if (isSidebarFocus) {
            neighborPart = layoutService.getVisibleNeighborPart(Parts.SIDEBAR_PART, this.direction);
        }

        if (isAuxiliaryBarFocus) {
            neighborPart = layoutService.getVisibleNeighborPart(Parts.AUXILIARYBAR_PART, this.direction);
        }

        if (neighborPart === Parts.EDITOR_PART) {
            if (!this.navigateBackToEditorGroup(this.toGroupDirection(this.direction), editorGroupService)) {
                this.navigateToEditorGroup(
                    this.direction === Direction.Right ? GroupLocation.FIRST : GroupLocation.LAST,
                    editorGroupService
                );
            }
        } else if (neighborPart === Parts.SIDEBAR_PART) {
            this.navigateToSidebar(layoutService, paneCompositeService)?.catch(onUnexpectedError);
        } else if (neighborPart === Parts.PANEL_PART) {
            this.navigateToPanel(layoutService, paneCompositeService)?.catch(onUnexpectedError);
        } else if (neighborPart === Parts.AUXILIARYBAR_PART) {
            this.navigateToAuxiliaryBar(layoutService, paneCompositeService)?.catch(onUnexpectedError);
        }
    }

    private async navigateToPanel(
        layoutService: IWorkbenchLayoutService,
        paneCompositeService: IPaneCompositePartService
    ): Promise<IComposite | boolean> {
        if (!layoutService.isVisible(Parts.PANEL_PART)) {
            return false;
        }

        const activePanel = paneCompositeService.getActivePaneComposite(ViewContainerLocation.Panel);
        if (!activePanel) {
            return false;
        }

        const activePanelId = activePanel.getId();

        const res = await paneCompositeService.openPaneComposite(activePanelId, ViewContainerLocation.Panel, true);
        if (!res) {
            return false;
        }

        return res;
    }

    private async navigateToSidebar(
        layoutService: IWorkbenchLayoutService,
        paneCompositeService: IPaneCompositePartService
    ): Promise<IPaneComposite | boolean> {
        if (!layoutService.isVisible(Parts.SIDEBAR_PART)) {
            return false;
        }

        const activeViewlet = paneCompositeService.getActivePaneComposite(ViewContainerLocation.Sidebar);
        if (!activeViewlet) {
            return false;
        }
        const activeViewletId = activeViewlet.getId();

        const viewlet = await paneCompositeService.openPaneComposite(
            activeViewletId,
            ViewContainerLocation.Sidebar,
            true
        );
        return !!viewlet;
    }

    private async navigateToAuxiliaryBar(
        layoutService: IWorkbenchLayoutService,
        paneCompositeService: IPaneCompositePartService
    ): Promise<IComposite | boolean> {
        if (!layoutService.isVisible(Parts.AUXILIARYBAR_PART)) {
            return false;
        }

        const activePanel = paneCompositeService.getActivePaneComposite(ViewContainerLocation.AuxiliaryBar);
        if (!activePanel) {
            return false;
        }

        const activePanelId = activePanel.getId();

        const res = await paneCompositeService.openPaneComposite(
            activePanelId,
            ViewContainerLocation.AuxiliaryBar,
            true
        );
        if (!res) {
            return false;
        }

        return res;
    }

    private navigateAcrossEditorGroup(direction: GroupDirection, editorGroupService: IEditorGroupsService): boolean {
        return this.doNavigateToEditorGroup({ direction }, editorGroupService);
    }

    private navigateToEditorGroup(location: GroupLocation, editorGroupService: IEditorGroupsService): boolean {
        return this.doNavigateToEditorGroup({ location }, editorGroupService);
    }

    private navigateBackToEditorGroup(direction: GroupDirection, editorGroupService: IEditorGroupsService): boolean {
        if (!editorGroupService.activeGroup) {
            return false;
        }

        const oppositeDirection = this.toOppositeDirection(direction);

        // Check to see if there is a group in between the last
        // active group and the direction of movement

        const groupInBetween = editorGroupService.findGroup(
            { direction: oppositeDirection },
            editorGroupService.activeGroup
        );
        if (!groupInBetween) {
            // No group in between means we can return
            // focus to the last active editor group

            editorGroupService.activeGroup.focus();
            return true;
        }

        return false;
    }

    private toGroupDirection(direction: Direction): GroupDirection {
        switch (direction) {
            case Direction.Down:
                return GroupDirection.DOWN;
            case Direction.Left:
                return GroupDirection.LEFT;
            case Direction.Right:
                return GroupDirection.RIGHT;
            case Direction.Up:
                return GroupDirection.UP;
        }
    }

    private toOppositeDirection(direction: GroupDirection): GroupDirection {
        switch (direction) {
            case GroupDirection.UP:
                return GroupDirection.DOWN;
            case GroupDirection.RIGHT:
                return GroupDirection.LEFT;
            case GroupDirection.LEFT:
                return GroupDirection.RIGHT;
            case GroupDirection.DOWN:
                return GroupDirection.UP;
        }
    }

    private doNavigateToEditorGroup(scope: IFindGroupScope, editorGroupService: IEditorGroupsService): boolean {
        const targetGroup = editorGroupService.findGroup(scope, editorGroupService.activeGroup);
        if (targetGroup) {
            targetGroup.focus();

            return true;
        }

        return false;
    }
}

registerAction2(
    class extends BaseNavigationAction {
        constructor() {
            super(
                {
                    id: NAVIGATE_VIEW_COMMANDS.left,
                    title: localize2('navigateLeft', 'Navigate to the View on the Left'),
                    category: Categories.View,
                    f1: true
                },
                Direction.Left
            );
        }
    }
);

registerAction2(
    class extends BaseNavigationAction {
        constructor() {
            super(
                {
                    id: NAVIGATE_VIEW_COMMANDS.right,
                    title: localize2('navigateRight', 'Navigate to the View on the Right'),
                    category: Categories.View,
                    f1: true
                },
                Direction.Right
            );
        }
    }
);

registerAction2(
    class extends BaseNavigationAction {
        constructor() {
            super(
                {
                    id: NAVIGATE_VIEW_COMMANDS.up,
                    title: localize2('navigateUp', 'Navigate to the View Above'),
                    category: Categories.View,
                    f1: true
                },
                Direction.Up
            );
        }
    }
);

registerAction2(
    class extends BaseNavigationAction {
        constructor() {
            super(
                {
                    id: NAVIGATE_VIEW_COMMANDS.down,
                    title: localize2('navigateDown', 'Navigate to the View Below'),
                    category: Categories.View,
                    f1: true
                },
                Direction.Down
            );
        }
    }
);

abstract class BaseFocusAction extends Action2 {
    constructor(
        options: IAction2Options,
        private readonly focusNext: boolean
    ) {
        super(options);
    }

    run(accessor: ServicesAccessor): void {
        const layoutService = accessor.get(IWorkbenchLayoutService);
        const editorService = accessor.get(IEditorService);

        this.focusNextOrPreviousPart(layoutService, editorService, this.focusNext);
    }

    private findVisibleNeighbour(layoutService: IWorkbenchLayoutService, part: Parts, next: boolean): Parts {
        const activeWindow = getActiveWindow();
        const windowIsAuxiliary = isAuxiliaryWindow(activeWindow);

        let neighbour: Parts;
        if (windowIsAuxiliary) {
            switch (part) {
                case Parts.EDITOR_PART:
                    neighbour = Parts.STATUSBAR_PART;
                    break;
                default:
                    neighbour = Parts.EDITOR_PART;
            }
        } else {
            switch (part) {
                case Parts.EDITOR_PART:
                    neighbour = next ? Parts.PANEL_PART : Parts.SIDEBAR_PART;
                    break;
                case Parts.PANEL_PART:
                    neighbour = next ? Parts.AUXILIARYBAR_PART : Parts.EDITOR_PART;
                    break;
                case Parts.AUXILIARYBAR_PART:
                    neighbour = next ? Parts.STATUSBAR_PART : Parts.PANEL_PART;
                    break;
                case Parts.STATUSBAR_PART:
                    neighbour = next ? Parts.ACTIVITYBAR_PART : Parts.AUXILIARYBAR_PART;
                    break;
                case Parts.ACTIVITYBAR_PART:
                    neighbour = next ? Parts.SIDEBAR_PART : Parts.STATUSBAR_PART;
                    break;
                case Parts.SIDEBAR_PART:
                    neighbour = next ? Parts.EDITOR_PART : Parts.ACTIVITYBAR_PART;
                    break;
                default:
                    neighbour = Parts.EDITOR_PART;
            }
        }

        if (layoutService.isVisible(neighbour, activeWindow) || neighbour === Parts.EDITOR_PART) {
            return neighbour;
        }

        return this.findVisibleNeighbour(layoutService, neighbour, next);
    }

    private focusNextOrPreviousPart(
        layoutService: IWorkbenchLayoutService,
        editorService: IEditorService,
        next: boolean
    ): void {
        let currentlyFocusedPart: Parts | undefined;
        if (editorService.activeEditorPane?.hasFocus() || layoutService.hasFocus(Parts.EDITOR_PART)) {
            currentlyFocusedPart = Parts.EDITOR_PART;
        } else if (layoutService.hasFocus(Parts.ACTIVITYBAR_PART)) {
            currentlyFocusedPart = Parts.ACTIVITYBAR_PART;
        } else if (layoutService.hasFocus(Parts.STATUSBAR_PART)) {
            currentlyFocusedPart = Parts.STATUSBAR_PART;
        } else if (layoutService.hasFocus(Parts.SIDEBAR_PART)) {
            currentlyFocusedPart = Parts.SIDEBAR_PART;
        } else if (layoutService.hasFocus(Parts.AUXILIARYBAR_PART)) {
            currentlyFocusedPart = Parts.AUXILIARYBAR_PART;
        } else if (layoutService.hasFocus(Parts.PANEL_PART)) {
            currentlyFocusedPart = Parts.PANEL_PART;
        }

        layoutService.focusPart(
            currentlyFocusedPart
                ? this.findVisibleNeighbour(layoutService, currentlyFocusedPart, next)
                : Parts.EDITOR_PART,
            getActiveWindow()
        );
    }
}

registerAction2(
    class extends BaseFocusAction {
        constructor() {
            super(
                {
                    id: 'workbench.action.focusNextPart',
                    title: localize2('focusNextPart', 'Focus Next Part'),
                    category: Categories.View,
                    f1: true,
                    keybinding: { primary: KeyCode.F6, weight: KeybindingWeight.WorkbenchContrib }
                },
                true
            );
        }
    }
);

registerAction2(
    class extends BaseFocusAction {
        constructor() {
            super(
                {
                    id: 'workbench.action.focusPreviousPart',
                    title: localize2('focusPreviousPart', 'Focus Previous Part'),
                    category: Categories.View,
                    f1: true,
                    keybinding: { primary: KeyMod.Shift | KeyCode.F6, weight: KeybindingWeight.WorkbenchContrib }
                },
                false
            );
        }
    }
);
