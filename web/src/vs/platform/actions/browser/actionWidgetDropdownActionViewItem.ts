/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, append } from '@vswork/core/browser/dom.js';
import { BaseActionViewItem } from '@vswork/ui/base/actionbar/actionViewItems.js';
import { ILabelRenderer } from '@vswork/ui/base/dropdown/dropdown.js';
import { getBaseLayerHoverDelegate } from '@vswork/ui/base/hover/hoverDelegate2.js';
import { getDefaultHoverDelegate } from '@vswork/ui/base/hover/hoverDelegateFactory.js';
import { IAction } from '@vswork/core/common/actions.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';

import { IActionWidgetService } from '@/vs/platform/actionWidget/browser/actionWidget.js';
import { ActionWidgetDropdown, IActionWidgetDropdownOptions } from '@/vs/platform/actionWidget/browser/actionWidgetDropdown.js';
import { IContextKeyService } from '@/vs/platform/contextkey/common/contextkey.js';
import { IKeybindingService } from '@/vs/platform/keybinding/common/keybinding.js';
import { ITelemetryService } from '@/vs/platform/telemetry/common/telemetry.js';

/**
 * Action view item for the custom action widget dropdown widget.
 * Very closely based off of `DropdownMenuActionViewItem`, would be good to have some code re-use in the future
 */
export class ActionWidgetDropdownActionViewItem extends BaseActionViewItem {
    private actionWidgetDropdown: ActionWidgetDropdown | undefined;
    private actionItem: HTMLElement | null = null;
    private readonly _onDidChangeDropdownVisibility = this._register(new Emitter<boolean>());
    /** Fires as the dropdown opens and closes. */
    protected readonly onDidChangeDropdownVisibility: Event<boolean> = this._onDidChangeDropdownVisibility.event;
    constructor(
        action: IAction,
        private readonly actionWidgetOptions: Omit<IActionWidgetDropdownOptions, 'label' | 'labelRenderer'>,
        @IActionWidgetService
        private readonly _actionWidgetService: IActionWidgetService,
        @IKeybindingService private readonly _keybindingService: IKeybindingService,
        @IContextKeyService private readonly _contextKeyService: IContextKeyService,
        @ITelemetryService private readonly _telemetryService: ITelemetryService
    ) {
        super(undefined, action);
    }

    override render(container: HTMLElement): void {
        this.actionItem = container;

        const labelRenderer: ILabelRenderer = (el: HTMLElement): IDisposable | null => {
            this.element = append(el, $('a.action-label'));
            return this.renderLabel(this.element);
        };

        this.actionWidgetDropdown = this._register(
            new ActionWidgetDropdown(
                container,
                { ...this.actionWidgetOptions, labelRenderer },
                this._actionWidgetService,
                this._keybindingService,
                this._telemetryService
            )
        );
        this._register(
            this.actionWidgetDropdown.onDidChangeVisibility((visible) => {
                this.element?.setAttribute('aria-expanded', `${visible}`);
                this._onDidChangeDropdownVisibility.fire(visible);
            })
        );

        this.updateTooltip();
        this.updateEnabled();
    }

    protected renderLabel(element: HTMLElement): IDisposable | null {
        // todo@aeschli: remove codicon, should come through `this.options.classNames`
        element.classList.add('codicon');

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

    protected override updateAriaLabel(): void {
        if (this.element) {
            this.setAriaLabelAttributes(this.element);
        }
    }

    protected setAriaLabelAttributes(element: HTMLElement): void {
        element.setAttribute('role', 'button');
        element.setAttribute('aria-haspopup', 'true');
        if (!element.hasAttribute('aria-expanded')) {
            element.setAttribute('aria-expanded', 'false');
        }
        element.ariaLabel = this.getTooltip() + ' - ' + (element.textContent || this._action.label) || '';
    }

    protected override getTooltip() {
        const tooltip = this.action.tooltip ?? this.action.label;
        return this._keybindingService.appendKeybinding(tooltip, this.action.id, this._contextKeyService);
    }

    show(): void {
        this.actionWidgetDropdown?.show();
    }

    hide(): void {
        this.actionWidgetDropdown?.hide();
    }

    protected setDropdownEnabled(enabled: boolean): void {
        this.actionWidgetDropdown?.setEnabled(enabled && this.action.enabled);
    }

    protected override updateEnabled(): void {
        const disabled = !this.action.enabled;
        this.actionItem?.classList.toggle('disabled', disabled);
        this.element?.classList.toggle('disabled', disabled);
        this.setDropdownEnabled(true);
    }
}
