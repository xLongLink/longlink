/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { renderActionWidget } from '@/ui/base/actionWidget/actionWidget.js';
import * as dom from '@/vs/base/browser/dom.js';
import { hasRequiredAncestorClasses, IAnchor } from '@/ui/base/contextview/contextview.js';
import { IAction } from '@/vs/base/common/actions.js';
import { disposableTimeout } from '@/vs/base/common/async.js';
import { KeyCode, KeyMod } from '@/vs/base/common/keyCodes.js';
import { Disposable, IDisposable, MutableDisposable } from '@/vs/base/common/lifecycle.js';
import { StandardMouseEvent } from '@/vs/base/browser/mouseEvent.js';
import { IListAccessibilityProvider } from '@/ui/base/list/listWidget.js';
import { localize, localize2 } from '@/vs/nls.js';

import { Action2, registerAction2 } from '@/vs/platform/actions/common/actions.js';
import { ContextKeyExpr, IContextKeyService, RawContextKey } from '@/vs/platform/contextkey/common/contextkey.js';
import { IContextViewService } from '@/vs/platform/contextview/browser/contextView.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';
import { createDecorator, IInstantiationService, ServicesAccessor } from '@/vs/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@/vs/platform/keybinding/common/keybindingsRegistry.js';
import { inputActiveOptionBackground, registerColor } from '@/vs/platform/theme/common/colorRegistry.js';
import {
    acceptSelectedActionCommand,
    ActionList,
    IActionListDelegate,
    IActionListItem,
    IActionListOptions,
    IActionListUpdateOptions,
    previewSelectedActionCommand
} from '@/ui/base/actionWidget/actionList.js';
import { ACTION_WIDGET_ANIMATED_CLASS, finishActionWidgetOpeningAnimation } from '@/ui/base/actionWidget/actionWidgetMotion.js';

registerColor(
    'actionBar.toggledBackground',
    inputActiveOptionBackground,
    localize('actionBar.toggledBackground', 'Background color for toggled action items in action bar.')
);

const ACTION_WIDGET_CLOSE_START_OPACITY_VARIABLE = '--action-widget-close-start-opacity';
const ACTION_WIDGET_CLOSE_START_TRANSFORM_VARIABLE = '--action-widget-close-start-transform';

const ActionWidgetContextKeys = {
    Visible: new RawContextKey<boolean>(
        'codeActionMenuVisible',
        false,
        localize('codeActionMenuVisible', 'Whether the action widget list is visible')
    ),
    FilterFocused: new RawContextKey<boolean>(
        'codeActionMenuFilterFocused',
        false,
        localize('codeActionMenuFilterFocused', 'Whether the action widget filter input is focused')
    )
};

export const IActionWidgetService = createDecorator<IActionWidgetService>('actionWidgetService');

export interface IActionWidgetService {
    readonly _serviceBrand: undefined;

    show<T>(
        user: string,
        supportsPreview: boolean,
        items: readonly IActionListItem<T>[],
        delegate: IActionListDelegate<T>,
        anchor: HTMLElement | StandardMouseEvent | IAnchor,
        container: HTMLElement | undefined,
        actionBarActions?: readonly IAction[],
        accessibilityProvider?: Partial<IListAccessibilityProvider<IActionListItem<T>>>,
        listOptions?: IActionListOptions,
        contextViewLayer?: number
    ): void;

    /**
     * Replaces the items of the currently shown widget in place, without closing
     * or repositioning it. Preserves the current filter. When `focusItemId` is
     * provided, focuses that item; otherwise preserves the focused item.
     */
    updateItems<T>(
        items: readonly IActionListItem<T>[],
        focusItemId?: string,
        options?: IActionListUpdateOptions
    ): void;

    /**
     * The item currently focused in the shown widget, if any.
     */
    getFocusedElement<T>(): IActionListItem<T> | undefined;

    /**
     * Focuses the item with the given id in the currently shown widget, without
     * rebuilding the list.
     */
    focusItemById(itemId: string): void;

    /** Collapses the section that contains the focused item. */
    collapseSection(): void;

    /** Expands the section that contains the focused item. */
    expandSection(): void;

    setFilter(value: string, focusItemId?: string): void;

    hide(didCancel?: boolean): void;

    /**
     * Whether the widget shown by the given user has the keyboard focus.
     */
    hasFocus(user: string): boolean;

    readonly isVisible: boolean;
}

export class ActionWidgetService extends Disposable implements IActionWidgetService {
    declare readonly _serviceBrand: undefined;

    get isVisible() {
        return ActionWidgetContextKeys.Visible.getValue(this._contextKeyService) || false;
    }

    private readonly _list = this._register(new MutableDisposable<ActionList<unknown>>());
    private readonly _closeAnimation = this._register(new MutableDisposable<IDisposable>());
    private _widgetElement: HTMLElement | undefined;
    private _widgetUser: string | undefined;
    private _closingList: ActionList<unknown> | undefined;

    constructor(
        @IContextViewService
        private readonly _contextViewService: IContextViewService,
        @IContextKeyService private readonly _contextKeyService: IContextKeyService,
        @IInstantiationService
        private readonly _instantiationService: IInstantiationService
    ) {
        super();
    }

    show<T>(
        user: string,
        supportsPreview: boolean,
        items: readonly IActionListItem<T>[],
        delegate: IActionListDelegate<T>,
        anchor: HTMLElement | StandardMouseEvent | IAnchor,
        container: HTMLElement | undefined,
        actionBarActions?: readonly IAction[],
        accessibilityProvider?: Partial<IListAccessibilityProvider<IActionListItem<T>>>,
        listOptions?: IActionListOptions,
        contextViewLayer?: number
    ): void {
        const visibleContext = ActionWidgetContextKeys.Visible.bindTo(this._contextKeyService);
        const list = this._instantiationService.createInstance(
            ActionList,
            user,
            supportsPreview,
            items,
            delegate,
            accessibilityProvider,
            listOptions,
            anchor
        );
        this._contextViewService.showContextView(
            {
                getAnchor: () => anchor,
                render: (container: HTMLElement) => {
                    visibleContext.set(true);
                    this._widgetUser = user;
                    this._list.value = list;
                    const { widget, renderDisposables } = renderActionWidget(
                        container,
                        ActionWidgetContextKeys.FilterFocused.bindTo(this._contextKeyService),
                        () => this.hide(true),
                        list,
                        actionBarActions ?? [],
                        listOptions
                    );
                    this._widgetElement = widget;
                    return renderDisposables;
                },
                onHide: (didCancel?: boolean) => {
                    visibleContext.reset();
                    this._onWidgetClosed(didCancel);
                },
                get anchorPosition() {
                    return list.anchorPosition;
                },
                focus: () => list.focus(),
                layer: contextViewLayer
            },
            container,
            false
        );
    }

    hasFocus(user: string): boolean {
        return this._widgetUser === user && !!this._widgetElement && dom.isAncestorOfActiveElement(this._widgetElement);
    }

    acceptSelected(preview?: boolean) {
        this._list.value?.acceptSelected(preview);
    }

    updateItems<T>(
        items: readonly IActionListItem<T>[],
        focusItemId?: string,
        options?: IActionListUpdateOptions
    ): void {
        if (this._widgetElement) {
            finishActionWidgetOpeningAnimation(this._widgetElement);
        }
        (this._list.value as ActionList<T> | undefined)?.updateItems(items, focusItemId, options);
    }

    getFocusedElement<T>(): IActionListItem<T> | undefined {
        return (this._list.value as ActionList<T> | undefined)?.getFocusedElement();
    }

    focusItemById(itemId: string): void {
        this._list.value?.focusItemById(itemId);
    }

    focusPrevious() {
        this._list?.value?.focusPrevious();
    }

    focusNext() {
        this._list?.value?.focusNext();
    }

    collapseSection() {
        this._list?.value?.collapseFocusedSection();
    }

    expandSection() {
        this._list?.value?.expandFocusedSection();
    }

    toggleSection(): boolean {
        return this._list?.value?.toggleFocusedSection() ?? false;
    }

    setFilter(value: string, focusItemId?: string): void {
        this._list.value?.setFilter(value, focusItemId);
    }

    clearFilter(): boolean {
        return this._list?.value?.clearFilter() ?? false;
    }

    hide(didCancel?: boolean) {
        const list = this._list.value;
        const widget = this._widgetElement;
        if (!list || this._closingList === list) {
            return;
        }

        const closeAnimation = list.closeAnimation;
        if (
            !widget ||
            !closeAnimation ||
            closeAnimation.duration <= 0 ||
            !hasRequiredAncestorClasses(widget, closeAnimation.requiredAncestorClasses)
        ) {
            this._closingList = list;
            list.hide(didCancel);
            return;
        }

        this._closingList = list;
        const computedStyle = dom.getWindow(widget).getComputedStyle(widget);
        widget.style.setProperty(ACTION_WIDGET_CLOSE_START_OPACITY_VARIABLE, computedStyle.opacity);
        widget.style.setProperty(ACTION_WIDGET_CLOSE_START_TRANSFORM_VARIABLE, computedStyle.transform);
        widget.classList.remove(ACTION_WIDGET_ANIMATED_CLASS);
        widget.classList.add(closeAnimation.className);
        list.hide(didCancel, false);
        this._closeAnimation.value = disposableTimeout(() => {
            if (this._list.value === list) {
                this._contextViewService.hideContextView(didCancel);
            }
        }, closeAnimation.duration);
    }

    clear() {
        this._closeAnimation.clear();
        this._closingList = undefined;
        this._widgetElement?.style.removeProperty(ACTION_WIDGET_CLOSE_START_OPACITY_VARIABLE);
        this._widgetElement?.style.removeProperty(ACTION_WIDGET_CLOSE_START_TRANSFORM_VARIABLE);
        this._widgetElement = undefined;
        this._widgetUser = undefined;
        this._list.clear();
    }

    private _onWidgetClosed(didCancel?: boolean): void {
        if (this._closingList === this._list.value) {
            this.clear();
            return;
        }
        this._closeAnimation.clear();
        this._closingList = undefined;
        this._widgetElement = undefined;
        this._list.value?.hide(didCancel);
    }
}

registerSingleton(IActionWidgetService, ActionWidgetService, InstantiationType.Delayed);

const weight = KeybindingWeight.EditorContrib + 1000;

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'hideCodeActionWidget',
                title: localize2('hideCodeActionWidget.title', 'Hide action widget'),
                precondition: ActionWidgetContextKeys.Visible,
                keybinding: { weight, primary: KeyCode.Escape, secondary: [KeyMod.Shift | KeyCode.Escape] }
            });
        }

        run(accessor: ServicesAccessor): void {
            accessor.get(IActionWidgetService).hide(true);
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'clearFilterCodeActionWidget',
                title: localize2('clearFilterCodeActionWidget.title', 'Clear action widget filter'),
                precondition: ContextKeyExpr.and(
                    ActionWidgetContextKeys.Visible,
                    ActionWidgetContextKeys.FilterFocused
                ),
                keybinding: { weight: weight + 1, primary: KeyCode.Escape }
            });
        }

        run(accessor: ServicesAccessor): void {
            const widgetService = accessor.get(IActionWidgetService);
            if (widgetService instanceof ActionWidgetService) {
                if (!widgetService.clearFilter()) {
                    widgetService.hide(true);
                }
            }
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'selectPrevCodeAction',
                title: localize2('selectPrevCodeAction.title', 'Select previous action'),
                precondition: ActionWidgetContextKeys.Visible,
                keybinding: {
                    weight,
                    primary: KeyCode.UpArrow,
                    secondary: [KeyMod.CtrlCmd | KeyCode.UpArrow],
                    mac: {
                        primary: KeyCode.UpArrow,
                        secondary: [KeyMod.CtrlCmd | KeyCode.UpArrow, KeyMod.WinCtrl | KeyCode.KeyP]
                    }
                }
            });
        }

        run(accessor: ServicesAccessor): void {
            const widgetService = accessor.get(IActionWidgetService);
            if (widgetService instanceof ActionWidgetService) {
                widgetService.focusPrevious();
            }
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'selectNextCodeAction',
                title: localize2('selectNextCodeAction.title', 'Select next action'),
                precondition: ActionWidgetContextKeys.Visible,
                keybinding: {
                    weight,
                    primary: KeyCode.DownArrow,
                    secondary: [KeyMod.CtrlCmd | KeyCode.DownArrow],
                    mac: {
                        primary: KeyCode.DownArrow,
                        secondary: [KeyMod.CtrlCmd | KeyCode.DownArrow, KeyMod.WinCtrl | KeyCode.KeyN]
                    }
                }
            });
        }

        run(accessor: ServicesAccessor): void {
            const widgetService = accessor.get(IActionWidgetService);
            if (widgetService instanceof ActionWidgetService) {
                widgetService.focusNext();
            }
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'collapseSectionCodeAction',
                title: localize2('collapseSectionCodeAction.title', 'Collapse section'),
                precondition: ContextKeyExpr.and(
                    ActionWidgetContextKeys.Visible,
                    ActionWidgetContextKeys.FilterFocused.negate()
                ),
                keybinding: { weight, primary: KeyCode.LeftArrow }
            });
        }

        run(accessor: ServicesAccessor): void {
            const widgetService = accessor.get(IActionWidgetService);
            if (widgetService instanceof ActionWidgetService) {
                widgetService.collapseSection();
            }
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'expandSectionCodeAction',
                title: localize2('expandSectionCodeAction.title', 'Expand section'),
                precondition: ContextKeyExpr.and(
                    ActionWidgetContextKeys.Visible,
                    ActionWidgetContextKeys.FilterFocused.negate()
                ),
                keybinding: { weight, primary: KeyCode.RightArrow }
            });
        }

        run(accessor: ServicesAccessor): void {
            const widgetService = accessor.get(IActionWidgetService);
            if (widgetService instanceof ActionWidgetService) {
                widgetService.expandSection();
            }
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'toggleSectionCodeAction',
                title: localize2('toggleSectionCodeAction.title', 'Toggle section'),
                precondition: ContextKeyExpr.and(
                    ActionWidgetContextKeys.Visible,
                    ActionWidgetContextKeys.FilterFocused.negate()
                ),
                keybinding: { weight, primary: KeyCode.Space }
            });
        }

        run(accessor: ServicesAccessor): void {
            const widgetService = accessor.get(IActionWidgetService);
            if (widgetService instanceof ActionWidgetService) {
                if (!widgetService.toggleSection()) {
                    widgetService.acceptSelected();
                }
            }
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: acceptSelectedActionCommand,
                title: localize2('acceptSelected.title', 'Accept selected action'),
                precondition: ActionWidgetContextKeys.Visible,
                keybinding: { weight, primary: KeyCode.Enter, secondary: [KeyMod.CtrlCmd | KeyCode.Period] }
            });
        }

        run(accessor: ServicesAccessor): void {
            const widgetService = accessor.get(IActionWidgetService);
            if (widgetService instanceof ActionWidgetService) {
                widgetService.acceptSelected();
            }
        }
    }
);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: previewSelectedActionCommand,
                title: localize2('previewSelected.title', 'Preview selected action'),
                precondition: ActionWidgetContextKeys.Visible,
                keybinding: { weight, primary: KeyMod.CtrlCmd | KeyCode.Enter }
            });
        }

        run(accessor: ServicesAccessor): void {
            const widgetService = accessor.get(IActionWidgetService);
            if (widgetService instanceof ActionWidgetService) {
                widgetService.acceptSelected(true);
            }
        }
    }
);
