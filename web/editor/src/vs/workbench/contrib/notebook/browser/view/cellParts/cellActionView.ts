/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DOM from '@vswork/core/browser/dom.js';
import { EventType as TouchEventType } from '@vswork/core/browser/touch.js';
import { IActionViewItemProvider } from '@vswork/core/browser/ui/actionbar/actionbar.js';
import { IActionProvider } from '@vswork/core/browser/ui/dropdown/dropdown.js';
import type { IManagedHover } from '@vswork/core/browser/ui/hover/hover.js';
import { getDefaultHoverDelegate } from '@vswork/core/browser/ui/hover/hoverDelegateFactory.js';
import { renderLabelWithIcons } from '@vswork/core/browser/ui/iconLabel/iconLabels.js';
import { IAction } from '@vswork/core/common/actions.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import * as types from '@vswork/core/common/types.js';
import {
    IMenuEntryActionViewItemOptions,
    MenuEntryActionViewItem,
    SubmenuEntryActionViewItem
} from '@vswork/platform/actions/browser/menuEntryActionViewItem.js';
import { MenuItemAction, SubmenuItemAction } from '@vswork/platform/actions/common/actions.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';

export class CodiconActionViewItem extends MenuEntryActionViewItem {
    protected override updateLabel(): void {
        if (this.options.label && this.label) {
            DOM.reset(this.label, ...renderLabelWithIcons(this._commandAction.label ?? ''));
        }
    }
}

export class ActionViewWithLabel extends MenuEntryActionViewItem {
    private _actionLabel?: HTMLAnchorElement;

    override render(container: HTMLElement): void {
        super.render(container);
        container.classList.add('notebook-action-view-item');
        this._actionLabel = document.createElement('a');
        container.appendChild(this._actionLabel);
        this.updateLabel();
    }

    protected override updateLabel() {
        if (this._actionLabel) {
            this._actionLabel.classList.add('notebook-label');
            this._actionLabel.innerText = this._action.label;
        }
    }
}
export class UnifiedSubmenuActionView extends SubmenuEntryActionViewItem {
    private _actionLabel?: HTMLAnchorElement;
    private _hover?: IManagedHover;
    private _primaryAction: IAction | undefined;

    constructor(
        action: SubmenuItemAction,
        options: IMenuEntryActionViewItemOptions | undefined,
        private readonly _renderLabel: boolean,
        readonly subActionProvider: IActionProvider,
        readonly subActionViewItemProvider: IActionViewItemProvider | undefined,
        @IKeybindingService _keybindingService: IKeybindingService,
        @IContextMenuService _contextMenuService: IContextMenuService,
        @IThemeService _themeService: IThemeService,
        @IHoverService private readonly _hoverService: IHoverService
    ) {
        super(
            action,
            { ...options, hoverDelegate: options?.hoverDelegate ?? getDefaultHoverDelegate('element') },
            _keybindingService,
            _contextMenuService,
            _themeService
        );
    }

    override render(container: HTMLElement): void {
        super.render(container);
        container.classList.add('notebook-action-view-item');
        container.classList.add('notebook-action-view-item-unified');
        this._actionLabel = document.createElement('a');
        container.appendChild(this._actionLabel);

        this._hover = this._register(
            this._hoverService.setupManagedHover(
                this.options.hoverDelegate ?? getDefaultHoverDelegate('element'),
                this._actionLabel,
                ''
            )
        );

        this.updateLabel();

        for (const event of [DOM.EventType.CLICK, DOM.EventType.MOUSE_DOWN, TouchEventType.Tap]) {
            this._register(DOM.addDisposableListener(container, event, (e: DOM.EventLike) => this.onClick(e, true)));
        }
    }

    override onClick(event: DOM.EventLike, preserveFocus = false): void {
        DOM.EventHelper.stop(event, true);
        const context = types.isUndefinedOrNull(this._context)
            ? this.options?.useEventAsContext
                ? event
                : { preserveFocus }
            : this._context;
        this.actionRunner.run(this._primaryAction ?? this._action, context);
    }

    protected override updateLabel() {
        const actions = this.subActionProvider.getActions();
        if (this._actionLabel) {
            const primaryAction = actions[0];
            this._primaryAction = primaryAction;

            if (primaryAction && primaryAction instanceof MenuItemAction) {
                const element = this.element;

                if (element && primaryAction.item.icon && ThemeIcon.isThemeIcon(primaryAction.item.icon)) {
                    const iconClasses = ThemeIcon.asClassNameArray(primaryAction.item.icon);
                    // remove all classes started with 'codicon-'
                    element.classList.forEach((cl) => {
                        if (cl.startsWith('codicon-')) {
                            element.classList.remove(cl);
                        }
                    });
                    element.classList.add(...iconClasses);
                }

                if (this._renderLabel) {
                    this._actionLabel.classList.add('notebook-label');
                    this._actionLabel.innerText = this._action.label;
                    Promise.resolve(
                        this._hover?.update(primaryAction.tooltip.length ? primaryAction.tooltip : primaryAction.label)
                    ).catch(onUnexpectedError);
                }
            } else {
                if (this._renderLabel) {
                    this._actionLabel.classList.add('notebook-label');
                    this._actionLabel.innerText = this._action.label;
                    Promise.resolve(
                        this._hover?.update(this._action.tooltip.length ? this._action.tooltip : this._action.label)
                    ).catch(onUnexpectedError);
                }
            }
        }
    }
}
