/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BreadcrumbsControl } from '@/ui/workbench/parts/editor/breadcrumbsControl.js';
import { timeout } from '@/vs/base/common/async.js';
import { CancellationToken } from '@/vs/base/common/cancellation.js';
import { onUnexpectedError } from '@/vs/base/common/errors.js';
import { KeyCode, KeyMod } from '@/vs/base/common/keyCodes.js';
import { URI } from '@/vs/base/common/uri.js';
import { localize, localize2 } from '@/vs/nls.js';
import { Categories } from '@/vs/platform/action/common/actionCommonCategories.js';
import { Action2, MenuId, registerAction2 } from '@/vs/platform/actions/common/actions.js';
import { IClipboardService } from '@/vs/platform/clipboard/common/clipboardService.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { ContextKeyExpr } from '@/vs/platform/contextkey/common/contextkey.js';
import { IFileStat } from '@/vs/platform/files/common/files.js';
import { IInstantiationService, ServicesAccessor } from '@/vs/platform/instantiation/common/instantiation.js';
import { KeybindingsRegistry, KeybindingWeight } from '@/vs/platform/keybinding/common/keybindingsRegistry.js';
import {
    IListService,
    WorkbenchAsyncDataTree,
    WorkbenchDataTree,
    WorkbenchListFocusContextKey
} from '@/vs/platform/list/browser/listService.js';
import { BreadcrumbsConfig, IBreadcrumbsService } from '@/vs/workbench/browser/parts/editor/breadcrumbs.js';
import { IEditorGroupsService } from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService, SIDE_GROUP } from '@/vs/workbench/services/editor/common/editorService.js';
import { IOutline, IOutlineService, OutlineTarget } from '@/vs/workbench/services/outline/browser/outline.js';

//#region commands

// toggle command
registerAction2(
    class ToggleBreadcrumb extends Action2 {
        constructor() {
            super({
                id: 'breadcrumbs.toggle',
                title: localize2('cmd.toggle', 'Toggle Breadcrumbs'),
                shortTitle: localize2('cmd.toggle.short', 'Breadcrumbs'),
                category: Categories.View,
                toggled: {
                    condition: ContextKeyExpr.equals('config.breadcrumbs.enabled', true),
                    title: localize('cmd.toggle2', 'Breadcrumbs'),
                    mnemonicTitle: localize(
                        { key: 'miBreadcrumbs2', comment: ['&& denotes a mnemonic'] },
                        '&&Breadcrumbs'
                    )
                },
                menu: [
                    { id: MenuId.CommandPalette },
                    { id: MenuId.MenubarAppearanceMenu, group: '4_editor', order: 2 },
                    { id: MenuId.NotebookToolbar, group: 'notebookLayout', order: 2 },
                    { id: MenuId.StickyScrollContext },
                    { id: MenuId.NotebookStickyScrollContext, group: 'notebookView', order: 2 },
                    { id: MenuId.NotebookToolbarContext, group: 'notebookView', order: 2 }
                ]
            });
        }

        run(accessor: ServicesAccessor): void {
            const config = accessor.get(IConfigurationService);
            const breadCrumbsConfig = BreadcrumbsConfig.IsEnabled.bindTo(config);
            const value = breadCrumbsConfig.getValue();
            breadCrumbsConfig.updateValue(!value)?.catch(onUnexpectedError);
            breadCrumbsConfig.dispose();
        }
    }
);

// focus/focus-and-select
function focusAndSelectHandler(accessor: ServicesAccessor, select: boolean): void {
    // find widget and focus/select
    const groups = accessor.get(IEditorGroupsService);
    const breadcrumbs = accessor.get(IBreadcrumbsService);
    const widget = breadcrumbs.getWidget(groups.activeGroup.id);
    if (widget) {
        const item = widget.getItems().at(-1);
        widget.setFocused(item);
        if (select) {
            widget.setSelection(item, BreadcrumbsControl.Payload_Pick);
        }
    }
}
registerAction2(
    class FocusAndSelectBreadcrumbs extends Action2 {
        constructor() {
            super({
                id: 'breadcrumbs.focusAndSelect',
                title: localize2('cmd.focusAndSelect', 'Focus and Select Breadcrumbs'),
                precondition: BreadcrumbsControl.CK_BreadcrumbsVisible,
                keybinding: {
                    weight: KeybindingWeight.WorkbenchContrib,
                    primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Period,
                    when: BreadcrumbsControl.CK_BreadcrumbsPossible
                },
                f1: true
            });
        }
        run(accessor: ServicesAccessor, ..._args: unknown[]): void {
            focusAndSelectHandler(accessor, true);
        }
    }
);

registerAction2(
    class FocusBreadcrumbs extends Action2 {
        constructor() {
            super({
                id: 'breadcrumbs.focus',
                title: localize2('cmd.focus', 'Focus Breadcrumbs'),
                precondition: BreadcrumbsControl.CK_BreadcrumbsVisible,
                keybinding: {
                    weight: KeybindingWeight.WorkbenchContrib,
                    primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Semicolon,
                    when: BreadcrumbsControl.CK_BreadcrumbsPossible
                },
                f1: true
            });
        }
        run(accessor: ServicesAccessor, ..._args: unknown[]): void {
            focusAndSelectHandler(accessor, false);
        }
    }
);

// this commands is only enabled when breadcrumbs are
// disabled which it then enables and focuses
KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'breadcrumbs.toggleToOn',
    weight: KeybindingWeight.WorkbenchContrib,
    primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Period,
    when: ContextKeyExpr.not('config.breadcrumbs.enabled'),
    handler: async (accessor) => {
        const instant = accessor.get(IInstantiationService);
        const config = accessor.get(IConfigurationService);
        // check if enabled and iff not enable
        const isEnabled = BreadcrumbsConfig.IsEnabled.bindTo(config);
        if (!isEnabled.getValue()) {
            await isEnabled.updateValue(true);
            await timeout(50); // hacky - the widget might not be ready yet...
        }
        isEnabled.dispose();
        return instant.invokeFunction(focusAndSelectHandler, true);
    }
});

// navigation
KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'breadcrumbs.focusNext',
    weight: KeybindingWeight.WorkbenchContrib,
    primary: KeyCode.RightArrow,
    secondary: [KeyMod.CtrlCmd | KeyCode.RightArrow],
    mac: { primary: KeyCode.RightArrow, secondary: [KeyMod.Alt | KeyCode.RightArrow] },
    when: ContextKeyExpr.and(BreadcrumbsControl.CK_BreadcrumbsVisible, BreadcrumbsControl.CK_BreadcrumbsActive),
    handler(accessor) {
        const groups = accessor.get(IEditorGroupsService);
        const breadcrumbs = accessor.get(IBreadcrumbsService);
        const widget = breadcrumbs.getWidget(groups.activeGroup.id);
        if (!widget) {
            return;
        }
        widget.focusNext();
    }
});
KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'breadcrumbs.focusPrevious',
    weight: KeybindingWeight.WorkbenchContrib,
    primary: KeyCode.LeftArrow,
    secondary: [KeyMod.CtrlCmd | KeyCode.LeftArrow],
    mac: { primary: KeyCode.LeftArrow, secondary: [KeyMod.Alt | KeyCode.LeftArrow] },
    when: ContextKeyExpr.and(BreadcrumbsControl.CK_BreadcrumbsVisible, BreadcrumbsControl.CK_BreadcrumbsActive),
    handler(accessor) {
        const groups = accessor.get(IEditorGroupsService);
        const breadcrumbs = accessor.get(IBreadcrumbsService);
        const widget = breadcrumbs.getWidget(groups.activeGroup.id);
        if (!widget) {
            return;
        }
        widget.focusPrev();
    }
});
KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'breadcrumbs.focusNextWithPicker',
    weight: KeybindingWeight.WorkbenchContrib + 1,
    primary: KeyMod.CtrlCmd | KeyCode.RightArrow,
    mac: { primary: KeyMod.Alt | KeyCode.RightArrow },
    when: ContextKeyExpr.and(
        BreadcrumbsControl.CK_BreadcrumbsVisible,
        BreadcrumbsControl.CK_BreadcrumbsActive,
        WorkbenchListFocusContextKey
    ),
    handler(accessor) {
        const groups = accessor.get(IEditorGroupsService);
        const breadcrumbs = accessor.get(IBreadcrumbsService);
        const widget = breadcrumbs.getWidget(groups.activeGroup.id);
        if (!widget) {
            return;
        }
        widget.focusNext();
    }
});
KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'breadcrumbs.focusPreviousWithPicker',
    weight: KeybindingWeight.WorkbenchContrib + 1,
    primary: KeyMod.CtrlCmd | KeyCode.LeftArrow,
    mac: { primary: KeyMod.Alt | KeyCode.LeftArrow },
    when: ContextKeyExpr.and(
        BreadcrumbsControl.CK_BreadcrumbsVisible,
        BreadcrumbsControl.CK_BreadcrumbsActive,
        WorkbenchListFocusContextKey
    ),
    handler(accessor) {
        const groups = accessor.get(IEditorGroupsService);
        const breadcrumbs = accessor.get(IBreadcrumbsService);
        const widget = breadcrumbs.getWidget(groups.activeGroup.id);
        if (!widget) {
            return;
        }
        widget.focusPrev();
    }
});
KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'breadcrumbs.selectFocused',
    weight: KeybindingWeight.WorkbenchContrib,
    primary: KeyCode.Enter,
    secondary: [KeyCode.DownArrow],
    when: ContextKeyExpr.and(BreadcrumbsControl.CK_BreadcrumbsVisible, BreadcrumbsControl.CK_BreadcrumbsActive),
    handler(accessor) {
        const groups = accessor.get(IEditorGroupsService);
        const breadcrumbs = accessor.get(IBreadcrumbsService);
        const widget = breadcrumbs.getWidget(groups.activeGroup.id);
        if (!widget) {
            return;
        }
        widget.setSelection(widget.getFocused(), BreadcrumbsControl.Payload_Pick);
    }
});
KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'breadcrumbs.revealFocused',
    weight: KeybindingWeight.WorkbenchContrib,
    primary: KeyCode.Space,
    secondary: [KeyMod.CtrlCmd | KeyCode.Enter],
    when: ContextKeyExpr.and(BreadcrumbsControl.CK_BreadcrumbsVisible, BreadcrumbsControl.CK_BreadcrumbsActive),
    handler(accessor) {
        const groups = accessor.get(IEditorGroupsService);
        const breadcrumbs = accessor.get(IBreadcrumbsService);
        const widget = breadcrumbs.getWidget(groups.activeGroup.id);
        if (!widget) {
            return;
        }
        widget.setSelection(widget.getFocused(), BreadcrumbsControl.Payload_Reveal);
    }
});
KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'breadcrumbs.selectEditor',
    weight: KeybindingWeight.WorkbenchContrib + 1,
    primary: KeyCode.Escape,
    when: ContextKeyExpr.and(BreadcrumbsControl.CK_BreadcrumbsVisible, BreadcrumbsControl.CK_BreadcrumbsActive),
    handler(accessor) {
        const groups = accessor.get(IEditorGroupsService);
        const breadcrumbs = accessor.get(IBreadcrumbsService);
        const widget = breadcrumbs.getWidget(groups.activeGroup.id);
        if (!widget) {
            return;
        }
        widget.setFocused(undefined);
        widget.setSelection(undefined);
        groups.activeGroup.activeEditorPane?.focus();
    }
});
KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'breadcrumbs.revealFocusedFromTreeAside',
    weight: KeybindingWeight.WorkbenchContrib,
    primary: KeyMod.CtrlCmd | KeyCode.Enter,
    when: ContextKeyExpr.and(
        BreadcrumbsControl.CK_BreadcrumbsVisible,
        BreadcrumbsControl.CK_BreadcrumbsActive,
        WorkbenchListFocusContextKey
    ),
    handler(accessor) {
        const editors = accessor.get(IEditorService);
        const lists = accessor.get(IListService);

        const tree = lists.lastFocusedList;
        if (!(tree instanceof WorkbenchDataTree) && !(tree instanceof WorkbenchAsyncDataTree)) {
            return;
        }

        const element: unknown = tree.getFocus()[0];

        if (URI.isUri((<IFileStat>element)?.resource)) {
            // IFileStat: open file in editor
            return editors.openEditor(
                { resource: (<IFileStat>element).resource, options: { pinned: true } },
                SIDE_GROUP
            );
        }

        // IOutline: check if this the outline and iff so reveal element
        const input: unknown = tree.getInput();
        if (input && typeof (<IOutline<unknown>>input).outlineKind === 'string') {
            return (<IOutline<unknown>>input).reveal(element, { pinned: true, preserveFocus: false }, true, false);
        }
    }
});
//#endregion

registerAction2(
    class CopyBreadcrumbPath extends Action2 {
        constructor() {
            super({
                id: 'breadcrumbs.copyPath',
                title: localize2('cmd.copyPath', 'Copy Breadcrumbs Path'),
                category: Categories.View,
                precondition: ContextKeyExpr.and(
                    BreadcrumbsControl.CK_BreadcrumbsVisible,
                    BreadcrumbsControl.CK_BreadcrumbsHasSymbols
                ),
                f1: true,
                menu: [
                    {
                        id: MenuId.EditorTitleContext,
                        group: '1_cutcopypaste',
                        order: 100,
                        when: ContextKeyExpr.and(
                            BreadcrumbsControl.CK_BreadcrumbsPossible,
                            BreadcrumbsControl.CK_BreadcrumbsHasSymbols
                        )
                    }
                ]
            });
        }
        async run(accessor: ServicesAccessor): Promise<void> {
            const groups = accessor.get(IEditorGroupsService);
            const clipboardService = accessor.get(IClipboardService);
            const configurationService = accessor.get(IConfigurationService);
            const outlineService = accessor.get(IOutlineService);

            if (!groups.activeGroup.activeEditorPane) {
                return;
            }

            const outline = await outlineService.createOutline(
                groups.activeGroup.activeEditorPane,
                OutlineTarget.Breadcrumbs,
                CancellationToken.None
            );
            if (!outline) {
                return;
            }

            const elements = outline.config.breadcrumbsDataSource.getBreadcrumbElements();
            const labels = elements.map((item) => item.label).filter(Boolean);

            outline.dispose();

            if (labels.length === 0) {
                return;
            }

            // Get separator with language override support
            const resource = groups.activeGroup.activeEditorPane.input.resource;
            const config = BreadcrumbsConfig.SymbolPathSeparator.bindTo(configurationService);
            const separator = config.getValue(resource && { resource }) ?? '.';
            config.dispose();

            const path = labels.join(separator);
            await clipboardService.writeText(path);
        }
    }
);
