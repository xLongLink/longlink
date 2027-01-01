/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { h } from '@/vs/base/browser/dom.js';
import { Separator } from '@/vs/base/common/actions.js';
import { Disposable, toDisposable } from '@/vs/base/common/lifecycle.js';
import { autorun, derived, IObservable, observableFromEvent } from '@/vs/base/common/observable.js';
import { URI } from '@/vs/base/common/uri.js';
import {
    getActionBarActions,
    MenuEntryActionViewItem
} from '@/ui/base/actions/menuEntryActionViewItem.js';
import { HiddenItemStrategy, MenuWorkbenchToolBar } from '@/ui/base/actions/toolbar.js';
import { IMenuService, MenuId, MenuItemAction } from '@/vs/platform/actions/common/actions.js';
import { IContextKeyService } from '@/vs/platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@/vs/platform/keybinding/common/keybinding.js';

export class FloatingEditorToolbarWidget extends Disposable {
    readonly element: HTMLElement;
    readonly hasActions: IObservable<boolean>;

    constructor(
        _menuId: MenuId,
        _scopedContextKeyService: IContextKeyService,
        _toolbarContext: IObservable<URI | undefined>,
        @IInstantiationService instantiationService: IInstantiationService,
        @IKeybindingService keybindingService: IKeybindingService,
        @IMenuService menuService: IMenuService
    ) {
        super();

        const menu = this._register(menuService.createMenu(_menuId, _scopedContextKeyService));
        const menuGroupsObs = observableFromEvent(this, menu.onDidChange, () => menu.getActions());

        const menuPrimaryActionsObs = derived((reader) => {
            const menuGroups = menuGroupsObs.read(reader);
            const { primary } = getActionBarActions(menuGroups, () => true);
            return primary.filter((a) => a.id !== Separator.ID);
        });

        this.hasActions = derived((reader) => menuPrimaryActionsObs.read(reader).length > 0);

        this.element = h('div.floating-menu-overlay-widget').root;
        this._register(toDisposable(() => this.element.remove()));

        this._register(
            autorun((reader) => {
                const primaryActions = menuPrimaryActionsObs.read(reader);
                const hasActions = primaryActions.length > 0;
                const menuPrimaryActionId = hasActions ? primaryActions[0].id : undefined;

                const isSingleButton = primaryActions.length === 1;
                this.element.classList.toggle('single-button', isSingleButton);
                // Set height explicitly to ensure that the floating menu element
                // is rendered in the lower right corner at the correct position.
                this.element.style.height = isSingleButton ? '28px' : '26px';

                if (!hasActions) {
                    return;
                }

                // Toolbar
                const toolbar = instantiationService.createInstance(MenuWorkbenchToolBar, this.element, _menuId, {
                    actionViewItemProvider: (action, options) => {
                        if (!(action instanceof MenuItemAction)) {
                            return undefined;
                        }

                        return instantiationService.createInstance(
                            class extends MenuEntryActionViewItem {
                                override render(container: HTMLElement): void {
                                    super.render(container);

                                    // Highlight primary action
                                    if (action.id === menuPrimaryActionId) {
                                        this.element?.classList.add('primary');
                                    }
                                }

                                protected override updateLabel(): void {
                                    const keybinding = keybindingService.lookupKeybinding(action.id);
                                    const keybindingLabel = keybinding ? keybinding.getLabel() : undefined;

                                    if (this.options.label && this.label) {
                                        this.label.textContent = keybindingLabel
                                            ? `${this._commandAction.label} (${keybindingLabel})`
                                            : this._commandAction.label;
                                    }
                                }
                            },
                            action,
                            { ...options, keybindingNotRenderedWithLabel: true }
                        );
                    },
                    hiddenItemStrategy: HiddenItemStrategy.Ignore,
                    menuOptions: { shouldForwardArgs: true },
                    telemetrySource: 'editor.overlayToolbar',
                    toolbarOptions: { primaryGroup: () => true, useSeparatorsInPrimaryActions: true }
                });

                reader.store.add(toolbar);
                reader.store.add(
                    autorun((reader) => {
                        const context = _toolbarContext.read(reader);
                        toolbar.context = context;
                    })
                );
            })
        );
    }
}
