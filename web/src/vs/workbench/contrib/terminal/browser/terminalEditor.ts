/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '@vswork/core/browser/dom.js';
import { IActionViewItem } from '@vswork/ui/base/actionbar/actionbar.js';
import { IBaseActionViewItemOptions } from '@vswork/ui/base/actionbar/actionViewItems.js';
import { IActionProvider } from '@vswork/ui/base/dropdown/dropdown.js';
import { IAction } from '@vswork/core/common/actions.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { handleAsync } from '@vswork/core/common/errors.js';
import { DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';
import { isLinux } from '@vswork/core/common/platform.js';
import { IAccessibilityService } from '@vswork/platform/accessibility/common/accessibility.js';
import {
    DropdownWithPrimaryActionViewItem,
    IDropdownWithPrimaryActionViewItemOptions
} from '@vswork/platform/actions/browser/dropdownWithPrimaryActionViewItem.js';
import { IMenu, IMenuService, MenuId, MenuItemAction } from '@vswork/platform/actions/common/actions.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { IEditorOptions } from '@vswork/platform/editor/common/editor.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { ITerminalProfile, TerminalLocation } from '@vswork/platform/terminal/common/terminal.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';

import { EditorPane } from '@/vs/workbench/browser/parts/editor/editorPane.js';
import { IEditorOpenContext } from '@/vs/workbench/common/editor.js';
import { IEditorGroup } from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import { ACTIVE_GROUP } from '@/vs/workbench/services/editor/common/editorService.js';
import { IWorkbenchLayoutService, Parts } from '@/vs/workbench/services/layout/browser/layoutService.js';
import { ITerminalProfileResolverService, ITerminalProfileService, TerminalCommandId } from '@/vs/workbench/contrib/terminal/common/terminal.js';
import {
    ITerminalConfigurationService,
    ITerminalEditorService,
    ITerminalService,
    terminalEditorId
} from '@/vs/workbench/contrib/terminal/browser/terminal.js';
import { openContextMenu } from '@/vs/workbench/contrib/terminal/browser/terminalContextMenu.js';
import { TerminalEditorInput } from '@/vs/workbench/contrib/terminal/browser/terminalEditorInput.js';
import { getTerminalActionBarArgs } from '@/vs/workbench/contrib/terminal/browser/terminalMenus.js';

export class TerminalEditorDropdownWithPrimaryActionViewItem extends DropdownWithPrimaryActionViewItem {
    readonly actionDisposables = this._register(new DisposableStore());
    private _onDidDispose?: () => void;

    constructor(
        primaryAction: MenuItemAction,
        dropdownAction: IAction,
        dropdownMenuActions: readonly IAction[] | IActionProvider,
        className: string,
        options: IDropdownWithPrimaryActionViewItemOptions | undefined,
        @IContextMenuService contextMenuProvider: IContextMenuService,
        @IKeybindingService keybindingService: IKeybindingService,
        @INotificationService notificationService: INotificationService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IThemeService themeService: IThemeService,
        @IAccessibilityService accessibilityService: IAccessibilityService
    ) {
        super(
            primaryAction,
            dropdownAction,
            dropdownMenuActions,
            className,
            options,
            contextMenuProvider,
            keybindingService,
            notificationService,
            contextKeyService,
            themeService,
            accessibilityService
        );
    }

    setOnDidDispose(fn: () => void): void {
        this._onDidDispose = fn;
    }

    override dispose(): void {
        this._onDidDispose?.();
        super.dispose();
    }
}

export class TerminalEditor extends EditorPane {
    private _editorInstanceElement: HTMLElement | undefined;
    private _overflowGuardElement: HTMLElement | undefined;

    private _editorInput?: TerminalEditorInput = undefined;

    private _lastDimension?: dom.Dimension;

    private readonly _dropdownMenu: IMenu;

    private readonly _instanceMenu: IMenu;

    private _cancelContextMenu: boolean = false;

    private readonly _newDropdowns: Set<TerminalEditorDropdownWithPrimaryActionViewItem> = new Set();

    private readonly _sessionDisposables = this._register(new DisposableStore());

    constructor(
        group: IEditorGroup,
        @ITelemetryService telemetryService: ITelemetryService,
        @IThemeService themeService: IThemeService,
        @IStorageService storageService: IStorageService,
        @ITerminalEditorService
        private readonly _terminalEditorService: ITerminalEditorService,
        @ITerminalProfileResolverService
        private readonly _terminalProfileResolverService: ITerminalProfileResolverService,
        @ITerminalService private readonly _terminalService: ITerminalService,
        @ITerminalConfigurationService
        private readonly _terminalConfigurationService: ITerminalConfigurationService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IMenuService menuService: IMenuService,
        @IInstantiationService
        private readonly _instantiationService: IInstantiationService,
        @IContextMenuService
        private readonly _contextMenuService: IContextMenuService,
        @ITerminalProfileService
        private readonly _terminalProfileService: ITerminalProfileService,
        @IWorkbenchLayoutService
        private readonly _workbenchLayoutService: IWorkbenchLayoutService
    ) {
        super(terminalEditorId, group, telemetryService, themeService, storageService);
        this._dropdownMenu = this._register(
            menuService.createMenu(MenuId.TerminalNewDropdownContext, contextKeyService)
        );
        this._instanceMenu = this._register(menuService.createMenu(MenuId.TerminalInstanceContext, contextKeyService));
        this._register(
            this._terminalProfileService.onDidChangeAvailableProfiles((profiles) => this._updateTabActionBar(profiles))
        );
        this._register(
            toDisposable(() => {
                for (const dropdown of Array.from(this._newDropdowns)) {
                    dropdown.dispose();
                }
                this._newDropdowns.clear();
            })
        );
    }

    override async setInput(
        newInput: TerminalEditorInput,
        options: IEditorOptions | undefined,
        context: IEditorOpenContext,
        token: CancellationToken
    ) {
        this._editorInput?.terminalInstance?.detachFromElement();
        this._editorInput = newInput;
        await super.setInput(newInput, options, context, token);
        this._editorInput.terminalInstance?.attachToElement(this._overflowGuardElement!);
        if (this._lastDimension) {
            this.layout(this._lastDimension);
        }
        this._editorInput.terminalInstance?.setVisible(
            this.isVisible() && this._workbenchLayoutService.isVisible(Parts.EDITOR_PART, this.window)
        );
        if (this._editorInput.terminalInstance) {
            // since the editor does not monitor focus changes, for ex. between the terminal
            // panel and the editors, this is needed so that the active instance gets set
            // when focus changes between them.
            this._sessionDisposables.add(
                this._editorInput.terminalInstance.onDidFocus(() => this._setActiveInstance())
            );
            this._editorInput.setCopyLaunchConfig(this._editorInput.terminalInstance.shellLaunchConfig);
        }
    }

    override clearInput(): void {
        super.clearInput();
        this._sessionDisposables.clear();
        if (
            this._overflowGuardElement &&
            this._editorInput?.terminalInstance?.domElement.parentElement === this._overflowGuardElement
        ) {
            this._editorInput.terminalInstance?.detachFromElement();
        }
        this._editorInput = undefined;
    }

    private _setActiveInstance(): void {
        if (!this._editorInput?.terminalInstance) {
            return;
        }
        this._terminalEditorService.setActiveInstance(this._editorInput.terminalInstance);
    }

    override focus() {
        super.focus();

        this._editorInput?.terminalInstance?.focus(true);
    }

    protected createEditor(parent: HTMLElement): void {
        this._editorInstanceElement = parent;
        this._overflowGuardElement = dom.$('.terminal-overflow-guard.terminal-editor');
        this._editorInstanceElement.appendChild(this._overflowGuardElement);
        this._registerListeners();
    }

    private _registerListeners(): void {
        if (!this._editorInstanceElement) {
            return;
        }
        this._register(
            dom.addDisposableListener(
                this._editorInstanceElement,
                'mousedown',
                handleAsync(async (event: MouseEvent) => {
                    const terminal =
                        isLinux && event.button === 1
                            ? this._editorInput?.terminalInstance
                            : this._terminalEditorService.activeInstance;
                    if (this._terminalEditorService.instances.length > 0 && terminal) {
                        const result = await terminal.handleMouseEvent(event, this._instanceMenu);
                        if (typeof result === 'object' && result.cancelContextMenu) {
                            this._cancelContextMenu = true;
                        }
                    }
                })
            )
        );
        this._register(
            dom.addDisposableListener(this._editorInstanceElement, 'contextmenu', (event: MouseEvent) => {
                const rightClickBehavior = this._terminalConfigurationService.config.rightClickBehavior;
                if (rightClickBehavior === 'nothing' && !event.shiftKey) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    this._cancelContextMenu = false;
                } else if (
                    !this._cancelContextMenu &&
                    rightClickBehavior !== 'copyPaste' &&
                    rightClickBehavior !== 'paste'
                ) {
                    if (!this._cancelContextMenu) {
                        openContextMenu(
                            this.window,
                            event,
                            this._editorInput?.terminalInstance,
                            this._instanceMenu,
                            this._contextMenuService
                        );
                    }
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    this._cancelContextMenu = false;
                }
            })
        );
    }

    private _updateTabActionBar(profiles: ITerminalProfile[]): void {
        for (const dropdown of this._newDropdowns) {
            dropdown.actionDisposables.clear();
            const actions = getTerminalActionBarArgs(
                TerminalLocation.Editor,
                profiles,
                this._getDefaultProfileName(),
                this._terminalProfileService.contributedProfiles,
                this._terminalService,
                this._dropdownMenu,
                dropdown.actionDisposables
            );
            dropdown.update(actions.dropdownAction, actions.dropdownMenuActions);
        }
    }

    layout(dimension: dom.Dimension): void {
        const instance = this._editorInput?.terminalInstance;
        if (instance) {
            instance.attachToElement(this._overflowGuardElement!);
            instance.layout(dimension);
        }
        this._lastDimension = dimension;
    }

    override setVisible(visible: boolean): void {
        super.setVisible(visible);
        this._editorInput?.terminalInstance?.setVisible(
            visible && this._workbenchLayoutService.isVisible(Parts.EDITOR_PART, this.window)
        );
    }

    override getActionViewItem(action: IAction, options: IBaseActionViewItemOptions): IActionViewItem | undefined {
        switch (action.id) {
            case TerminalCommandId.CreateTerminalEditorSameGroup: {
                if (action instanceof MenuItemAction) {
                    const location = { viewColumn: ACTIVE_GROUP };
                    const actionDisposables = new DisposableStore();
                    const actions = getTerminalActionBarArgs(
                        location,
                        this._terminalProfileService.availableProfiles,
                        this._getDefaultProfileName(),
                        this._terminalProfileService.contributedProfiles,
                        this._terminalService,
                        this._dropdownMenu,
                        actionDisposables
                    );
                    const dropdown = this._instantiationService.createInstance(
                        TerminalEditorDropdownWithPrimaryActionViewItem,
                        action,
                        actions.dropdownAction,
                        actions.dropdownMenuActions,
                        actions.className,
                        { hoverDelegate: options.hoverDelegate }
                    );
                    dropdown.actionDisposables.add(actionDisposables);
                    dropdown.update(actions.dropdownAction, actions.dropdownMenuActions);
                    dropdown.setOnDidDispose(() => this._newDropdowns.delete(dropdown));
                    this._newDropdowns.add(dropdown);
                    return dropdown;
                }
            }
        }
        return super.getActionViewItem(action, options);
    }

    private _getDefaultProfileName(): string | undefined {
        try {
            return this._terminalProfileService.getDefaultProfileName();
        } catch {
            return this._terminalProfileResolverService.defaultProfileName;
        }
    }
}
