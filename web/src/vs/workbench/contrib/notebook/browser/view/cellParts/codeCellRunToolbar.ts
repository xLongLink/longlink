/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ToolBar } from '@vswork/ui/base/toolbar/toolbar.js';
import { Action, IAction } from '@vswork/core/common/actions.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { MarshalledId } from '@vswork/core/common/marshallingIds.js';
import { localize } from '@vswork/core/nls.js';
import { EditorContextKeys } from '@vswork/editor/common/editorContextKeys.js';
import { DropdownWithPrimaryActionViewItem } from '@vswork/platform/actions/browser/dropdownWithPrimaryActionViewItem.js';
import { getActionBarActions } from '@vswork/platform/actions/browser/menuEntryActionViewItem.js';
import { IMenu, IMenuService, MenuId, MenuItemAction } from '@vswork/platform/actions/common/actions.js';
import { IContextKeyService, IScopedContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { InputFocusedContext } from '@vswork/platform/contextkey/common/contextkeys.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';

import {
    NOTEBOOK_CELL_EXECUTION_STATE,
    NOTEBOOK_CELL_LIST_FOCUSED,
    NOTEBOOK_CELL_TYPE,
    NOTEBOOK_EDITOR_FOCUSED
} from '@/vs/workbench/contrib/notebook/common/notebookContextKeys.js';
import { INotebookCellActionContext } from '@/vs/workbench/contrib/notebook/browser/controller/coreActions.js';
import { ICellViewModel, INotebookEditorDelegate } from '@/vs/workbench/contrib/notebook/browser/notebookBrowser.js';
import { CellContentPart } from '@/vs/workbench/contrib/notebook/browser/view/cellPart.js';
import { registerCellToolbarStickyScroll } from '@/vs/workbench/contrib/notebook/browser/view/cellParts/cellToolbarStickyScroll.js';

export class RunToolbar extends CellContentPart {
    private toolbar!: ToolBar;

    private primaryMenu: IMenu;
    private secondaryMenu: IMenu;

    constructor(
        readonly notebookEditor: INotebookEditorDelegate,
        readonly contextKeyService: IContextKeyService,
        readonly cellContainer: HTMLElement,
        readonly runButtonContainer: HTMLElement,
        primaryMenuId: MenuId,
        secondaryMenuId: MenuId,
        @IMenuService menuService: IMenuService,
        @IKeybindingService private readonly keybindingService: IKeybindingService,
        @IContextMenuService
        private readonly contextMenuService: IContextMenuService,
        @IInstantiationService
        private readonly instantiationService: IInstantiationService
    ) {
        super();

        this.primaryMenu = this._register(menuService.createMenu(primaryMenuId, contextKeyService));
        this.secondaryMenu = this._register(menuService.createMenu(secondaryMenuId, contextKeyService));
        this.createRunCellToolbar(runButtonContainer, cellContainer, contextKeyService);
        const updateActions = () => {
            const actions = this.getCellToolbarActions(this.primaryMenu);
            const primary = actions.primary[0]; // Only allow one primary action
            this.toolbar.setActions(primary ? [primary] : []);
        };
        updateActions();
        this._register(this.primaryMenu.onDidChange(updateActions));
        this._register(this.secondaryMenu.onDidChange(updateActions));
        this._register(this.notebookEditor.notebookOptions.onDidChangeOptions(updateActions));
    }

    override didRenderCell(element: ICellViewModel): void {
        this.cellDisposables.add(
            registerCellToolbarStickyScroll(this.notebookEditor, element, this.runButtonContainer)
        );

        if (this.notebookEditor.hasModel()) {
            const context: INotebookCellActionContext & { $mid: number } = {
                ui: true,
                cell: element,
                notebookEditor: this.notebookEditor,
                $mid: MarshalledId.NotebookCellActionContext
            };
            this.toolbar.context = context;
        }
    }

    getCellToolbarActions(menu: IMenu): { primary: IAction[]; secondary: IAction[] } {
        return getActionBarActions(menu.getActions({ shouldForwardArgs: true }), (g) => /^inline/.test(g));
    }

    private createRunCellToolbar(
        container: HTMLElement,
        cellContainer: HTMLElement,
        contextKeyService: IContextKeyService
    ) {
        const actionViewItemDisposables = this._register(new DisposableStore());
        const dropdownAction = this._register(
            new Action(
                'notebook.moreRunActions',
                localize('notebook.moreRunActionsLabel', 'More...'),
                'codicon-chevron-down',
                true
            )
        );

        const keybindingProvider = (action: IAction) =>
            this.keybindingService.lookupKeybinding(action.id, executionContextKeyService);
        const executionContextKeyService = this._register(getCodeCellExecutionContextKeyService(contextKeyService));
        this.toolbar = this._register(
            new ToolBar(container, this.contextMenuService, {
                getKeyBinding: keybindingProvider,
                actionViewItemProvider: (_action, _options) => {
                    actionViewItemDisposables.clear();

                    const primary = this.getCellToolbarActions(this.primaryMenu).primary[0];
                    if (!(primary instanceof MenuItemAction)) {
                        return undefined;
                    }

                    const secondary = this.getCellToolbarActions(this.secondaryMenu).secondary;
                    if (!secondary.length) {
                        return undefined;
                    }

                    const item = this.instantiationService.createInstance(
                        DropdownWithPrimaryActionViewItem,
                        primary,
                        dropdownAction,
                        secondary,
                        'notebook-cell-run-toolbar',
                        { ..._options, getKeyBinding: keybindingProvider }
                    );
                    actionViewItemDisposables.add(
                        item.onDidChangeDropdownVisibility((visible) => {
                            cellContainer.classList.toggle('cell-run-toolbar-dropdown-active', visible);
                        })
                    );

                    return item;
                },
                renderDropdownAsChildElement: true
            })
        );
    }
}

export function getCodeCellExecutionContextKeyService(contextKeyService: IContextKeyService): IScopedContextKeyService {
    // Create a fake ContextKeyService, and look up the keybindings within this context.
    const executionContextKeyService = contextKeyService.createScoped(document.createElement('div'));
    InputFocusedContext.bindTo(executionContextKeyService).set(true);
    EditorContextKeys.editorTextFocus.bindTo(executionContextKeyService).set(true);
    EditorContextKeys.focus.bindTo(executionContextKeyService).set(true);
    EditorContextKeys.textInputFocus.bindTo(executionContextKeyService).set(true);
    NOTEBOOK_CELL_EXECUTION_STATE.bindTo(executionContextKeyService).set('idle');
    NOTEBOOK_CELL_LIST_FOCUSED.bindTo(executionContextKeyService).set(true);
    NOTEBOOK_EDITOR_FOCUSED.bindTo(executionContextKeyService).set(true);
    NOTEBOOK_CELL_TYPE.bindTo(executionContextKeyService).set('code');

    return executionContextKeyService;
}
