/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ActionBar } from '@/ui/base/actionbar/actionbar.js';
import { ActionList, IActionListOptions } from '@/ui/base/actionWidget/actionList.js';
import {
    ACTION_WIDGET_ANIMATED_CLASS,
    ACTION_WIDGET_DROPDOWN_MOTION_CLASS
} from '@/ui/base/actionWidget/actionWidgetMotion.js';
import * as dom from '@/vs/base/browser/dom.js';
import { IAction } from '@/vs/base/common/actions.js';
import { disposableTimeout } from '@/vs/base/common/async.js';
import { KeyCode } from '@/vs/base/common/keyCodes.js';
import { DisposableStore, IDisposable, MutableDisposable } from '@/vs/base/common/lifecycle.js';
import type { IContextKey } from '@/vs/platform/contextkey/common/contextkey.js';

export function renderActionWidget(
    element: HTMLElement,
    filterFocusedContext: IContextKey<boolean>,
    hide: () => void,
    list: ActionList<unknown>,
    actionBarActions: readonly IAction[],
    listOptions: IActionListOptions | undefined
) {
    const widget = document.createElement('div');
    widget.classList.add('action-widget');
    const widgetClassNames = list.widgetClassName?.split(/\s+/).filter(Boolean);
    if (widgetClassNames?.length) {
        widget.classList.add(
            ...widgetClassNames.filter((className) => className !== ACTION_WIDGET_DROPDOWN_MOTION_CLASS)
        );
    }
    element.appendChild(widget);
    if (list.headerContainer) widget.appendChild(list.headerContainer);
    if (list.filterContainer) widget.appendChild(list.filterContainer);
    widget.appendChild(list.domNode);
    if (list.footerContainer) widget.appendChild(list.footerContainer);

    const renderDisposables = new DisposableStore();
    if (listOptions?.filterAsCombobox) {
        renderDisposables.add(
            dom.addStandardDisposableListener(widget, 'keydown', (e) => {
                if (e.keyCode === KeyCode.Escape && !e.browserEvent.isComposing) {
                    dom.EventHelper.stop(e, true);
                    hide();
                }
            })
        );
    }

    // Clicking the header banner must not move focus out of the list, which
    // would blur the widget and dismiss it.
    const headerContainer = list.headerContainer;
    if (headerContainer) {
        renderDisposables.add(dom.addDisposableGenericMouseDownListener(headerContainer, (e) => e.preventDefault()));
    }
    let suppressBlurHideUntil = 0;
    renderDisposables.add(
        dom.addDisposableGenericMouseDownListener(widget, () => {
            suppressBlurHideUntil = Date.now() + 1000;
        })
    );

    // Invisible div to block mouse interaction in the rest of the UI
    const menuBlock = document.createElement('div');
    const block = element.appendChild(menuBlock);
    block.classList.add('context-view-block');
    renderDisposables.add(dom.addDisposableGenericMouseDownListener(block, (e) => e.stopPropagation()));

    // Action bar
    let actionBarWidth = 0;
    if (actionBarActions.length) {
        const container = dom.append(widget, dom.$('.action-widget-action-bar'));
        const actionBar = renderDisposables.add(new ActionBar(container));
        actionBar.push(actionBarActions, { icon: false, label: true });
        actionBarWidth = actionBar.getContainer().offsetWidth;
    }

    const width = list.layout(actionBarWidth);
    widget.style.width = `${width}px`;

    // Track filter input focus state
    renderDisposables.add({ dispose: () => filterFocusedContext.reset() });
    if (list.filterInput) {
        const filterInput = list.filterInput;
        renderDisposables.add(dom.addDisposableListener(filterInput, 'focus', () => filterFocusedContext.set(true)));
        renderDisposables.add(dom.addDisposableListener(filterInput, 'blur', () => filterFocusedContext.set(false)));
    }

    const focusTracker = renderDisposables.add(dom.trackFocus(element));
    const pendingBlurHide = renderDisposables.add(new MutableDisposable<IDisposable>());
    renderDisposables.add(focusTracker.onDidFocus(() => pendingBlurHide.clear()));
    renderDisposables.add(
        focusTracker.onDidBlur(() => {
            const runBlurHide = () => {
                const remainingSuppression = suppressBlurHideUntil - Date.now();
                if (remainingSuppression > 0) {
                    pendingBlurHide.value = disposableTimeout(runBlurHide, remainingSuppression);
                    return;
                }
                // Don't hide if focus moved to a hover or submenu that belongs to this action widget
                const activeElement = dom.getActiveElement();
                if (
                    activeElement &&
                    (element.contains(activeElement) ||
                        activeElement.closest('.action-widget-hover') ||
                        activeElement.closest('.action-list-submenu-panel'))
                ) {
                    return;
                }
                hide();
            };
            pendingBlurHide.value = disposableTimeout(runBlurHide, 75);
        })
    );

    // Measure the popup before applying its entrance transform.
    if (widgetClassNames?.length) {
        widget.classList.add(...widgetClassNames);
    }
    widget.classList.add(ACTION_WIDGET_ANIMATED_CLASS);
    return { widget, renderDisposables };
}
