/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getActiveWindow } from '@vswork/core/browser/dom.js';
import { Action } from '@vswork/core/common/actions.js';
import { asPromise } from '@vswork/core/common/async.js';
import { KeyCode } from '@vswork/core/common/keyCodes.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { ServicesAccessor } from '@vswork/editor/browser/editorExtensions.js';
import { Categories } from '@vswork/platform/action/common/actionCommonCategories.js';
import { Action2, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { MANAGE_EXTENSION_COMMAND_ID } from '@vswork/platform/extensions/common/extensions.js';
import { KeybindingsRegistry, KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';

import { StatusBarFocused } from '@/vs/workbench/common/contextkeys.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { IWorkbenchLayoutService, Parts } from '@/vs/workbench/services/layout/browser/layoutService.js';
import { IStatusbarService } from '@/vs/workbench/services/statusbar/browser/statusbar.js';
import { StatusbarViewModel } from '@/vs/workbench/browser/parts/statusbar/statusbarModel.js';

export class ToggleStatusbarEntryVisibilityAction extends Action {
    constructor(
        id: string,
        label: string,
        private model: StatusbarViewModel
    ) {
        super(id, label, undefined, true);

        this.checked = !model.isHidden(id);
    }

    override run(): Promise<void> {
        return asPromise(() => {
            if (this.model.isHidden(this.id)) {
                this.model.show(this.id);
            } else {
                this.model.hide(this.id);
            }
        });
    }
}

export class HideStatusbarEntryAction extends Action {
    constructor(
        id: string,
        name: string,
        private model: StatusbarViewModel
    ) {
        super(id, localize('hide', "Hide '{0}'", name), undefined, true);
    }

    override run(): Promise<void> {
        return asPromise(() => {
            this.model.hide(this.id);
        });
    }
}

export class ManageExtensionAction extends Action {
    constructor(
        private readonly extensionId: string,
        @ICommandService private readonly commandService: ICommandService
    ) {
        super('statusbar.manage.extension', localize('manageExtension', 'Manage Extension'));
    }

    override run(): Promise<void> {
        return this.commandService.executeCommand(MANAGE_EXTENSION_COMMAND_ID, this.extensionId);
    }
}

KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'workbench.statusBar.focusPrevious',
    weight: KeybindingWeight.WorkbenchContrib,
    primary: KeyCode.LeftArrow,
    secondary: [KeyCode.UpArrow],
    when: StatusBarFocused,
    handler: (accessor: ServicesAccessor) => {
        const statusBarService = accessor.get(IStatusbarService);
        statusBarService.focusPreviousEntry();
    }
});

KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'workbench.statusBar.focusNext',
    weight: KeybindingWeight.WorkbenchContrib,
    primary: KeyCode.RightArrow,
    secondary: [KeyCode.DownArrow],
    when: StatusBarFocused,
    handler: (accessor: ServicesAccessor) => {
        const statusBarService = accessor.get(IStatusbarService);
        statusBarService.focusNextEntry();
    }
});

KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'workbench.statusBar.focusFirst',
    weight: KeybindingWeight.WorkbenchContrib,
    primary: KeyCode.Home,
    when: StatusBarFocused,
    handler: (accessor: ServicesAccessor) => {
        const statusBarService = accessor.get(IStatusbarService);
        statusBarService.focus(false);
        statusBarService.focusNextEntry();
    }
});

KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'workbench.statusBar.focusLast',
    weight: KeybindingWeight.WorkbenchContrib,
    primary: KeyCode.End,
    when: StatusBarFocused,
    handler: (accessor: ServicesAccessor) => {
        const statusBarService = accessor.get(IStatusbarService);
        statusBarService.focus(false);
        statusBarService.focusPreviousEntry();
    }
});

KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'workbench.statusBar.clearFocus',
    weight: KeybindingWeight.WorkbenchContrib,
    primary: KeyCode.Escape,
    when: StatusBarFocused,
    handler: (accessor: ServicesAccessor) => {
        const statusBarService = accessor.get(IStatusbarService);
        const editorService = accessor.get(IEditorService);
        if (statusBarService.isEntryFocused()) {
            statusBarService.focus(false);
        } else if (editorService.activeEditorPane) {
            editorService.activeEditorPane.focus();
        }
    }
});

class FocusStatusBarAction extends Action2 {
    constructor() {
        super({
            id: 'workbench.action.focusStatusBar',
            title: localize2('focusStatusBar', 'Focus Status Bar'),
            category: Categories.View,
            f1: true
        });
    }

    run(accessor: ServicesAccessor): Promise<void> {
        return asPromise(() => {
            const layoutService = accessor.get(IWorkbenchLayoutService);
            layoutService.focusPart(Parts.STATUSBAR_PART, getActiveWindow());
        });
    }
}

registerAction2(FocusStatusBarAction);
