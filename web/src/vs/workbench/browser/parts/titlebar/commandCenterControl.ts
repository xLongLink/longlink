/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isActiveDocument, reset } from '@vswork/core/browser/dom.js';
import { BaseActionViewItem, IBaseActionViewItemOptions } from '@vswork/ui/base/actionbar/actionViewItems.js';
import { IHoverDelegate } from '@vswork/ui/base/hover/hoverDelegate.js';
import { getDefaultHoverDelegate } from '@vswork/ui/base/hover/hoverDelegateFactory.js';
import { renderIcon } from '@vswork/ui/base/iconLabel/iconLabels.js';
import { IAction, SubmenuAction } from '@vswork/core/common/actions.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { autorun } from '@vswork/core/common/observable.js';
import { localize } from '@vswork/core/nls.js';
import { createActionViewItem } from '@vswork/platform/actions/browser/menuEntryActionViewItem.js';
import {
    HiddenItemStrategy,
    MenuWorkbenchToolBar,
    WorkbenchToolBar
} from '@vswork/platform/actions/browser/toolbar.js';
import { MenuId, MenuRegistry, SubmenuItemAction } from '@vswork/platform/actions/common/actions.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';

import { IEditorGroupsService } from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import { CommandCenterLabel } from '@/vs/workbench/browser/parts/titlebar/commandCenterLabel.js';
import { WindowTitle } from '@/vs/workbench/browser/parts/titlebar/windowTitle.js';

export class CommandCenterControl {
    private readonly _disposables = new DisposableStore();

    private readonly _onDidChangeVisibility = this._disposables.add(new Emitter<void>());
    readonly onDidChangeVisibility: Event<void> = this._onDidChangeVisibility.event;

    readonly element: HTMLElement = document.createElement('div');

    constructor(
        windowTitle: WindowTitle,
        hoverDelegate: IHoverDelegate,
        @IInstantiationService instantiationService: IInstantiationService,
        @IQuickInputService quickInputService: IQuickInputService
    ) {
        this.element.classList.add('command-center');

        const titleToolbar = instantiationService.createInstance(
            MenuWorkbenchToolBar,
            this.element,
            MenuId.CommandCenter,
            {
                contextMenu: MenuId.TitleBarContext,
                hiddenItemStrategy: HiddenItemStrategy.NoHide,
                toolbarOptions: { primaryGroup: () => true },
                telemetrySource: 'commandCenter',
                actionViewItemProvider: (action, options) => {
                    if (action instanceof SubmenuItemAction && action.item.submenu === MenuId.CommandCenterCenter) {
                        return instantiationService.createInstance(CommandCenterCenterViewItem, action, windowTitle, {
                            ...options,
                            hoverDelegate
                        });
                    } else {
                        return createActionViewItem(instantiationService, action, { ...options, hoverDelegate });
                    }
                }
            }
        );

        let quickInputVisible = false;
        this._disposables.add(
            Event.filter(
                quickInputService.onShow,
                () => isActiveDocument(this.element),
                this._disposables
            )(() => {
                quickInputVisible = true;
                this._setVisibility(quickInputService.alignment.get() !== 'top');
            })
        );
        this._disposables.add(
            quickInputService.onHide(() => {
                quickInputVisible = false;
                this._setVisibility(true);
            })
        );
        this._disposables.add(
            autorun((reader) => {
                const alignment = quickInputService.alignment.read(reader);
                if (quickInputVisible) {
                    this._setVisibility(alignment !== 'top');
                }
            })
        );
        this._disposables.add(titleToolbar);
    }

    private _setVisibility(show: boolean): void {
        this.element.classList.toggle('hide', !show);
        this._onDidChangeVisibility.fire();
    }

    dispose(): void {
        this._disposables.dispose();
    }
}

class CommandCenterCenterViewItem extends BaseActionViewItem {
    private static readonly _quickOpenCommandId = 'workbench.action.quickOpenWithModes';

    private readonly _hoverDelegate: IHoverDelegate;

    constructor(
        private readonly _submenu: SubmenuItemAction,
        private readonly _windowTitle: WindowTitle,
        options: IBaseActionViewItemOptions,
        @IHoverService private readonly _hoverService: IHoverService,
        @IKeybindingService private _keybindingService: IKeybindingService,
        @IInstantiationService private _instaService: IInstantiationService,
        @IEditorGroupsService private _editorGroupService: IEditorGroupsService
    ) {
        super(
            undefined,
            _submenu.actions.find((action) => action.id === 'workbench.action.quickOpenWithModes') ??
                _submenu.actions[0],
            options
        );
        this._hoverDelegate = options.hoverDelegate ?? getDefaultHoverDelegate('mouse');
    }

    override render(container: HTMLElement): void {
        super.render(container);
        container.classList.add('command-center-center');
        container.classList.toggle('multiple', this._submenu.actions.length > 1);

        const hover = this._store.add(
            this._hoverService.setupManagedHover(this._hoverDelegate, container, this.getTooltip())
        );

        // update label & tooltip when window title changes
        this._store.add(
            this._windowTitle.onDidChange(() => {
                Promise.resolve(hover.update(this.getTooltip())).catch(onUnexpectedError);
            })
        );

        const groups: (readonly IAction[])[] = [];
        for (const action of this._submenu.actions) {
            if (action instanceof SubmenuAction) {
                groups.push(action.actions);
            } else {
                groups.push([action]);
            }
        }

        for (let i = 0; i < groups.length; i++) {
            const group = groups[i];

            // nested toolbar
            const toolbar = this._instaService.createInstance(WorkbenchToolBar, container, {
                hiddenItemStrategy: HiddenItemStrategy.NoHide,
                telemetrySource: 'commandCenterCenter',
                actionViewItemProvider: (action, options) => {
                    options = { ...options, hoverDelegate: this._hoverDelegate };

                    if (action.id !== CommandCenterCenterViewItem._quickOpenCommandId) {
                        return createActionViewItem(this._instaService, action, options);
                    }

                    const { _hoverService, _hoverDelegate, _windowTitle, _editorGroupService, _instaService } = this;
                    const getTooltip = () => this.getTooltip();

                    return this._instaService.createInstance(
                        class CommandCenterQuickPickItem extends BaseActionViewItem {
                            constructor() {
                                super(undefined, action, options);
                            }

                            override render(container: HTMLElement): void {
                                super.render(container);
                                container.classList.toggle('command-center-quick-pick');
                                container.role = 'button';
                                container.setAttribute('aria-description', this.getTooltip());

                                const action = this.action;

                                const searchIcon = document.createElement('span');
                                searchIcon.ariaHidden = 'true';
                                searchIcon.className = action.class ?? '';
                                searchIcon.classList.add('search-icon');

                                // label: just workspace name and optional decorations
                                const labelElement = document.createElement('span');
                                labelElement.classList.add('search-label');
                                this._renderLabel(labelElement);
                                reset(container, searchIcon, labelElement);

                                const hover = this._store.add(
                                    _hoverService.setupManagedHover(_hoverDelegate, container, this.getTooltip())
                                );

                                // update label & tooltip when window title changes
                                this._store.add(
                                    _windowTitle.onDidChange(() => {
                                        Promise.resolve(hover.update(this.getTooltip())).catch(onUnexpectedError);
                                        this._renderLabel(labelElement);
                                    })
                                );

                                // update label & tooltip when tabs visibility changes
                                this._store.add(
                                    _editorGroupService.onDidChangeEditorPartOptions(
                                        ({ newPartOptions, oldPartOptions }) => {
                                            if (newPartOptions.showTabs !== oldPartOptions.showTabs) {
                                                Promise.resolve(hover.update(this.getTooltip())).catch(
                                                    onUnexpectedError
                                                );
                                                this._renderLabel(labelElement);
                                            }
                                        }
                                    )
                                );
                            }

                            private _label: CommandCenterLabel | undefined;

                            private _renderLabel(labelElement: HTMLElement): void {
                                this._label ??= this._store.add(
                                    _instaService.createInstance(CommandCenterLabel, labelElement, _hoverDelegate)
                                );
                                this._label.update(this._getLabel(), _windowTitle.folderLocationInfo);
                            }

                            protected override getTooltip() {
                                return getTooltip();
                            }

                            private _getLabel(): string {
                                return _windowTitle.getCommandCenterLabel({
                                    showFileName: _editorGroupService.partOptions.showTabs === 'none'
                                });
                            }
                        }
                    );
                }
            });
            toolbar.setActions(group);
            this._store.add(toolbar);

            // spacer
            if (i < groups.length - 1) {
                const icon = renderIcon(Codicon.circleSmallFilled);
                icon.style.padding = '0 8px';
                icon.style.height = '100%';
                icon.style.opacity = '0.5';
                container.appendChild(icon);
            }
        }
    }

    protected override getTooltip() {
        // tooltip: full windowTitle
        const kb = this._keybindingService.lookupKeybinding(this.action.id)?.getLabel();
        const title = kb
            ? localize(
                  'title',
                  'Search {0} ({1}) \u2014 {2}',
                  this._windowTitle.workspaceName,
                  kb,
                  this._windowTitle.value
              )
            : localize('title2', 'Search {0} \u2014 {1}', this._windowTitle.workspaceName, this._windowTitle.value);

        return title;
    }
}

MenuRegistry.appendMenuItem(MenuId.CommandCenter, {
    submenu: MenuId.CommandCenterCenter,
    title: localize('title3', 'Command Center'),
    icon: Codicon.shield,
    order: 101
});
