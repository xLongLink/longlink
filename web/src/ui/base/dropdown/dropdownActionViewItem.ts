/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Action, IAction, IActionRunner } from '@vswork/core/common/actions.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Emitter } from '@vswork/core/common/event.js';
import { ResolvedKeybinding } from '@vswork/core/common/keybindings.js';
import { KeyCode } from '@vswork/core/common/keyCodes.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import * as nls from '@vswork/core/nls.js';
import { IContextMenuProvider } from '@vswork/core/browser/contextmenu.js';
import { $, addDisposableListener, append, EventType, h } from '@vswork/core/browser/dom.js';
import { StandardKeyboardEvent } from '@vswork/core/browser/keyboardEvent.js';
import { IActionViewItemProvider } from '@/ui/base/actionbar/actionbar.js';
import {
    ActionViewItem,
    BaseActionViewItem,
    IActionViewItemOptions,
    IBaseActionViewItemOptions
} from '@/ui/base/actionbar/actionViewItems.js';
import { AnchorAlignment, IContextViewCloseAnimation } from '@/ui/base/contextview/contextview.js';
import { getBaseLayerHoverDelegate } from '@/ui/base/hover/hoverDelegate2.js';
import { getDefaultHoverDelegate } from '@/ui/base/hover/hoverDelegateFactory.js';
import '@/ui/base/dropdown/dropdown.css';
import { DropdownMenu, IActionProvider, IDropdownMenuOptions, ILabelRenderer } from '@/ui/base/dropdown/dropdown.js';

export interface IKeybindingProvider {
    (action: IAction): ResolvedKeybinding | undefined;
}

export interface IAnchorAlignmentProvider {
    (): AnchorAlignment;
}

export interface IDropdownMenuActionViewItemOptions extends IBaseActionViewItemOptions {
    readonly actionViewItemProvider?: IActionViewItemProvider;
    readonly keybindingProvider?: IKeybindingProvider;
    readonly actionRunner?: IActionRunner;
    readonly classNames?: string[] | string;
    readonly menuClassName?: string;
    readonly closeAnimation?: IContextViewCloseAnimation;
    readonly getAnchor?: () => HTMLElement;
    readonly anchorAlignmentProvider?: IAnchorAlignmentProvider;
    readonly menuAsChild?: boolean;
    readonly menuAsPopover?: boolean;
    readonly skipTelemetry?: boolean;
}

export class DropdownMenuActionViewItem extends BaseActionViewItem {
    private menuActionsOrProvider: readonly IAction[] | IActionProvider;
    private dropdownMenu: DropdownMenu | undefined;
    private contextMenuProvider: IContextMenuProvider;
    private actionItem: HTMLElement | null = null;

    private _onDidChangeVisibility = this._register(new Emitter<boolean>());
    get onDidChangeVisibility() {
        return this._onDidChangeVisibility.event;
    }

    protected override readonly options: IDropdownMenuActionViewItemOptions;

    constructor(
        action: IAction,
        menuActionsOrProvider: readonly IAction[] | IActionProvider,
        contextMenuProvider: IContextMenuProvider,
        options: IDropdownMenuActionViewItemOptions = {}
    ) {
        super(null, action, options);

        this.menuActionsOrProvider = menuActionsOrProvider;
        this.contextMenuProvider = contextMenuProvider;
        this.options = options;

        if (this.options.actionRunner) {
            this.actionRunner = this.options.actionRunner;
        }
    }

    override render(container: HTMLElement): void {
        this.actionItem = container;

        const labelRenderer: ILabelRenderer = (el: HTMLElement): IDisposable | null => {
            this.element = append(el, $('a.action-label'));
            this.setAriaLabelAttributes(this.element);
            return this.renderLabel(this.element);
        };

        const isActionsArray = Array.isArray(this.menuActionsOrProvider);
        const options: IDropdownMenuOptions = {
            contextMenuProvider: this.contextMenuProvider,
            labelRenderer: labelRenderer,
            isEnabled: () => this.action.enabled,
            menuAsChild: this.options.menuAsChild,
            menuAsPopover: this.options.menuAsPopover,
            actions: isActionsArray ? (this.menuActionsOrProvider as IAction[]) : undefined,
            actionProvider: isActionsArray ? undefined : (this.menuActionsOrProvider as IActionProvider),
            menuClassName: this.options.menuClassName,
            closeAnimation: this.options.closeAnimation,
            getAnchor: this.options.getAnchor,
            skipTelemetry: this.options.skipTelemetry
        };

        this.dropdownMenu = this._register(new DropdownMenu(container, options));
        this._register(
            this.dropdownMenu.onDidChangeVisibility((visible) => {
                this.element?.setAttribute('aria-expanded', `${visible}`);
                this._onDidChangeVisibility.fire(visible);
            })
        );

        this.dropdownMenu.menuOptions = {
            actionViewItemProvider: this.options.actionViewItemProvider,
            actionRunner: this.actionRunner,
            getKeyBinding: this.options.keybindingProvider,
            context: this._context
        };

        const anchorAlignmentProvider = this.options.anchorAlignmentProvider?.bind(this.options);
        if (anchorAlignmentProvider) {
            this.dropdownMenu.menuOptions = {
                ...this.dropdownMenu.menuOptions,
                get anchorAlignment(): AnchorAlignment {
                    return anchorAlignmentProvider();
                }
            };
        }

        this.updateTooltip();
        this.updateEnabled();
    }

    protected renderLabel(element: HTMLElement): IDisposable | null {
        let classNames: string[] = [];

        if (typeof this.options.classNames === 'string') {
            classNames = this.options.classNames.split(/\s+/g).filter((s) => !!s);
        } else if (this.options.classNames) {
            classNames = this.options.classNames;
        }

        // todo@aeschli: remove codicon, should come through `this.options.classNames`
        if (!classNames.find((c) => c === 'icon')) {
            classNames.push('codicon');
        }

        element.classList.add(...classNames);

        if (this._action.label) {
            this._register(
                getBaseLayerHoverDelegate().setupManagedHover(
                    this.options.hoverDelegate ?? getDefaultHoverDelegate('mouse'),
                    element,
                    this._action.label
                )
            );
        }

        return null;
    }

    protected setAriaLabelAttributes(element: HTMLElement): void {
        element.setAttribute('role', 'button');
        element.setAttribute('aria-haspopup', 'true');
        element.setAttribute('aria-expanded', 'false');
        element.ariaLabel = this._action.label || '';
    }

    protected override getTooltip(): string | undefined {
        let title: string | null = null;

        if (this.action.tooltip) {
            title = this.action.tooltip;
        } else if (this.action.label) {
            title = this.action.label;
        }

        return title ?? undefined;
    }

    override setActionContext(newContext: unknown): void {
        super.setActionContext(newContext);

        if (this.dropdownMenu) {
            if (this.dropdownMenu.menuOptions) {
                this.dropdownMenu.menuOptions.context = newContext;
            } else {
                this.dropdownMenu.menuOptions = { context: newContext };
            }
        }
    }

    show(): void {
        this.dropdownMenu?.show();
    }

    protected override updateEnabled(): void {
        const disabled = !this.action.enabled;
        this.actionItem?.classList.toggle('disabled', disabled);
        this.element?.classList.toggle('disabled', disabled);
        this.element?.setAttribute('aria-disabled', String(disabled));
    }
}

export interface IActionWithDropdownActionViewItemOptions extends IActionViewItemOptions {
    readonly menuActionsOrProvider: readonly IAction[] | IActionProvider;
    readonly menuActionClassNames?: string[];
    /** Runs the actions of the menu, instead of a runner of the menu's own. */
    readonly menuActionRunner?: IActionRunner;
    readonly keybindingProvider?: IKeybindingProvider;
    /** Gives a split button with filled labels the geometry of the split buttons of the Extensions editor header. */
    readonly filledSplitButton?: boolean;
}

export class ActionWithDropdownActionViewItem extends ActionViewItem {
    protected dropdownMenuActionViewItem: DropdownMenuActionViewItem | undefined;

    constructor(
        context: unknown,
        action: IAction,
        options: IActionWithDropdownActionViewItemOptions,
        private readonly contextMenuProvider: IContextMenuProvider
    ) {
        super(context, action, options);
    }

    override render(container: HTMLElement): void {
        super.render(container);
        if (this.element) {
            this.element.classList.add('action-dropdown-item');
            this.element.classList.toggle(
                'filled-split-button',
                !!(<IActionWithDropdownActionViewItemOptions>this.options).filledSplitButton
            );
            const menuActionsProvider = {
                getActions: () => {
                    const actionsProvider = (<IActionWithDropdownActionViewItemOptions>this.options)
                        .menuActionsOrProvider;
                    return Array.isArray(actionsProvider)
                        ? actionsProvider
                        : (actionsProvider as IActionProvider).getActions(); // TODO: microsoft/TypeScript#42768
                }
            };

            const menuActionClassNames =
                (<IActionWithDropdownActionViewItemOptions>this.options).menuActionClassNames || [];
            const separator = h('div.action-dropdown-item-separator', [h('div', {})]).root;
            separator.classList.toggle('prominent', menuActionClassNames.includes('prominent'));
            append(this.element, separator);

            this.dropdownMenuActionViewItem = this._register(
                new DropdownMenuActionViewItem(
                    this._register(
                        new Action(
                            'dropdownAction',
                            nls.localize('moreActions', 'More Actions...'),
                            undefined,
                            this.action.enabled
                        )
                    ),
                    menuActionsProvider,
                    this.contextMenuProvider,
                    {
                        classNames: [
                            'dropdown',
                            ...ThemeIcon.asClassNameArray(Codicon.dropDownButton),
                            ...menuActionClassNames
                        ],
                        hoverDelegate: this.options.hoverDelegate,
                        keybindingProvider: (<IActionWithDropdownActionViewItemOptions>this.options).keybindingProvider,
                        actionRunner: (<IActionWithDropdownActionViewItemOptions>this.options).menuActionRunner
                    }
                )
            );
            this.dropdownMenuActionViewItem.render(this.element);

            this._register(
                addDisposableListener(this.element, EventType.KEY_DOWN, (e) => {
                    // If we don't have any actions then the dropdown is hidden so don't try to focus it #164050
                    if (menuActionsProvider.getActions().length === 0) {
                        return;
                    }
                    const event = new StandardKeyboardEvent(e);
                    let handled: boolean = false;
                    if (this.dropdownMenuActionViewItem?.isFocused() && event.equals(KeyCode.LeftArrow)) {
                        handled = true;
                        this.dropdownMenuActionViewItem?.blur();
                        this.focus();
                    } else if (this.isFocused() && event.equals(KeyCode.RightArrow)) {
                        handled = true;
                        this.blur();
                        this.dropdownMenuActionViewItem?.focus();
                    }
                    if (handled) {
                        event.preventDefault();
                        event.stopPropagation();
                    }
                })
            );
        }
    }

    override blur(): void {
        super.blur();
        this.dropdownMenuActionViewItem?.blur();
    }

    override setFocusable(focusable: boolean): void {
        super.setFocusable(focusable);
        this.dropdownMenuActionViewItem?.setFocusable(focusable);
    }

    protected override updateEnabled(): void {
        super.updateEnabled();
        if (this.dropdownMenuActionViewItem) {
            this.dropdownMenuActionViewItem.action.enabled = this.action.enabled;
        }
    }
}
