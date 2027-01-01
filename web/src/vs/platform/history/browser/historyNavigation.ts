/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isActiveElement } from '@/vs/base/browser/dom.js';
import { IHistoryNavigationWidget } from '@/vs/base/browser/history.js';
import { onUnexpectedError } from '@/vs/base/common/errors.js';
import { KeyCode, KeyMod } from '@/vs/base/common/keyCodes.js';
import { DisposableStore, IDisposable, toDisposable } from '@/vs/base/common/lifecycle.js';
import { localize } from '@/vs/nls.js';
import {
    ContextKeyExpr,
    IContextKey,
    IContextKeyService,
    RawContextKey
} from '@/vs/platform/contextkey/common/contextkey.js';
import { KeybindingsRegistry, KeybindingWeight } from '@/vs/platform/keybinding/common/keybindingsRegistry.js';

export const historyNavigationVisible = new RawContextKey<boolean>(
    'suggestWidgetVisible',
    false,
    localize('suggestWidgetVisible', 'Whether suggestion are visible')
);

const HistoryNavigationWidgetFocusContext = 'historyNavigationWidgetFocus';
const HistoryNavigationForwardsEnablementContext = 'historyNavigationForwardsEnabled';
const HistoryNavigationBackwardsEnablementContext = 'historyNavigationBackwardsEnabled';

export interface IHistoryNavigationContext extends IDisposable {
    historyNavigationForwardsEnablement: IContextKey<boolean>;
    historyNavigationBackwardsEnablement: IContextKey<boolean>;
}

let lastFocusedWidget: IHistoryNavigationWidget | undefined = undefined;
const widgets: IHistoryNavigationWidget[] = [];

export function registerAndCreateHistoryNavigationContext(
    scopedContextKeyService: IContextKeyService,
    widget: IHistoryNavigationWidget
): IHistoryNavigationContext {
    if (widgets.includes(widget)) {
        throw new Error('Cannot register the same widget multiple times');
    }

    widgets.push(widget);
    const disposableStore = new DisposableStore();
    const historyNavigationWidgetFocus = new RawContextKey<boolean>(HistoryNavigationWidgetFocusContext, false).bindTo(
        scopedContextKeyService
    );
    const historyNavigationForwardsEnablement = new RawContextKey<boolean>(
        HistoryNavigationForwardsEnablementContext,
        true
    ).bindTo(scopedContextKeyService);
    const historyNavigationBackwardsEnablement = new RawContextKey<boolean>(
        HistoryNavigationBackwardsEnablementContext,
        true
    ).bindTo(scopedContextKeyService);

    const onDidFocus = () => {
        historyNavigationWidgetFocus.set(true);
        lastFocusedWidget = widget;
    };

    const onDidBlur = () => {
        historyNavigationWidgetFocus.set(false);
        if (lastFocusedWidget === widget) {
            lastFocusedWidget = undefined;
        }
    };

    // Check for currently being focused
    if (isActiveElement(widget.element)) {
        onDidFocus();
    }

    disposableStore.add(widget.onDidFocus(() => onDidFocus()));
    disposableStore.add(widget.onDidBlur(() => onDidBlur()));
    disposableStore.add(
        toDisposable(() => {
            widgets.splice(widgets.indexOf(widget), 1);
            onDidBlur();
        })
    );

    return {
        historyNavigationForwardsEnablement,
        historyNavigationBackwardsEnablement,
        dispose() {
            disposableStore.dispose();
        }
    };
}

KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'history.showPrevious',
    weight: KeybindingWeight.WorkbenchContrib,
    when: ContextKeyExpr.and(
        ContextKeyExpr.has(HistoryNavigationWidgetFocusContext),
        ContextKeyExpr.equals(HistoryNavigationBackwardsEnablementContext, true),
        historyNavigationVisible.isEqualTo(false)
    ),
    primary: KeyCode.UpArrow,
    secondary: [KeyMod.Alt | KeyCode.UpArrow],
    handler: (_accessor) => {
        Promise.resolve(lastFocusedWidget?.showPreviousValue()).catch(onUnexpectedError);
    }
});

KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: 'history.showNext',
    weight: KeybindingWeight.WorkbenchContrib,
    when: ContextKeyExpr.and(
        ContextKeyExpr.has(HistoryNavigationWidgetFocusContext),
        ContextKeyExpr.equals(HistoryNavigationForwardsEnablementContext, true),
        historyNavigationVisible.isEqualTo(false)
    ),
    primary: KeyCode.DownArrow,
    secondary: [KeyMod.Alt | KeyCode.DownArrow],
    handler: (_accessor) => {
        Promise.resolve(lastFocusedWidget?.showNextValue()).catch(onUnexpectedError);
    }
});
