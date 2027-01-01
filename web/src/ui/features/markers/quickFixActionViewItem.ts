/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DOM from '@/vs/base/browser/dom.js';
import { ActionViewItem, IActionViewItemOptions } from '@/ui/base/actionbar/actionViewItems.js';
import { IContextMenuService } from '@/vs/platform/contextview/browser/contextView.js';
import '@/ui/features/markers/markersViewActions.css';
import type { QuickFixAction } from '@/vs/workbench/contrib/markers/browser/markersViewActions.js';

export class QuickFixActionViewItem extends ActionViewItem {
    constructor(
        action: QuickFixAction,
        options: IActionViewItemOptions,
        @IContextMenuService
        private readonly contextMenuService: IContextMenuService
    ) {
        super(null, action, { ...options, icon: true, label: false });
    }

    public override onClick(event: DOM.EventLike): void {
        DOM.EventHelper.stop(event, true);
        this.showQuickFixes();
    }

    public showQuickFixes(): void {
        if (!this.element) {
            return;
        }
        if (!this.isEnabled()) {
            return;
        }
        const elementPosition = DOM.getDomNodePagePosition(this.element);
        const quickFixes = (<QuickFixAction>this.action).quickFixes;
        if (quickFixes.length) {
            this.contextMenuService.showContextMenu({
                getAnchor: () => ({
                    x: elementPosition.left + 10,
                    y: elementPosition.top + elementPosition.height + 4
                }),
                getActions: () => quickFixes
            });
        }
    }
}
