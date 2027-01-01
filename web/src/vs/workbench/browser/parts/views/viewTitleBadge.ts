/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import '@/vs/workbench/browser/parts/views/media/viewTitleBadge.css';
import { $, append } from '@vswork/core/browser/dom.js';
import type { IManagedHover } from '@vswork/ui/base/hover/hover.js';
import { getDefaultHoverDelegate } from '@vswork/ui/base/hover/hoverDelegateFactory.js';
import { Emitter } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';

import { IActivityService, IViewTitleBadge } from '@/vs/workbench/services/activity/common/activity.js';

/**
 * Renders the {@link IViewTitleBadge} of a view, as {@link IActivityService.showViewTitleBadge} shows it, after its title.
 */
export class ViewTitleBadgeWidget extends Disposable {
    readonly element: HTMLElement;
    private readonly icon: HTMLElement;
    private readonly label: HTMLElement;
    private readonly hover: IManagedHover;

    private _badge: IViewTitleBadge | undefined;
    get badge(): IViewTitleBadge | undefined {
        return this._badge;
    }

    private readonly _onDidChange = this._register(new Emitter<void>());
    readonly onDidChange = this._onDidChange.event;

    constructor(
        private viewId: string | undefined,
        @IActivityService private readonly activityService: IActivityService,
        @IHoverService hoverService: IHoverService
    ) {
        super();

        // The container takes the room left after the title, so the pill can drop its label when that room is small
        this.element = $('span.view-title-badge-container.hidden', { 'aria-hidden': 'true' });
        const pill = append(this.element, $('span.view-title-badge'));
        this.icon = append(pill, $('span.view-title-badge-icon'));
        this.label = append(pill, $('span.view-title-badge-label'));
        this.hover = this._register(hoverService.setupManagedHover(getDefaultHoverDelegate('mouse'), pill, ''));

        this._register(
            activityService.onDidChangeViewTitleBadge((id) => {
                if (id === this.viewId) {
                    this.update();
                }
            })
        );
        this.update();
    }

    /**
     * Shows the badge of the given view instead, or none.
     */
    setViewId(viewId: string | undefined): void {
        if (viewId !== this.viewId) {
            this.viewId = viewId;
            this.update();
        }
    }

    private update(): void {
        const badge = this.viewId ? this.activityService.getViewTitleBadge(this.viewId) : undefined;
        if (badge === this._badge) {
            return;
        }
        this._badge = badge;
        this.element.classList.toggle('hidden', !badge);
        this.icon.className = badge
            ? `view-title-badge-icon ${ThemeIcon.asClassName(badge.icon)}`
            : 'view-title-badge-icon';
        this.label.textContent = badge?.label ?? '';
        Promise.resolve(this.hover.update(badge?.tooltip ?? '')).catch(onUnexpectedError);
        this._onDidChange.fire();
    }
}
