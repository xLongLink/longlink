/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { reset } from '@/vs/base/browser/dom.js';
import { IActionViewItemProvider } from '@/ui/base/actionbar/actionbar.js';
import { ActionViewItem, IBaseActionViewItemOptions } from '@/ui/base/actionbar/actionViewItems.js';
import { renderLabelWithIcons } from '@/ui/base/iconLabel/iconLabels.js';
import { IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';
import { createActionViewItem } from '@/ui/base/actions/menuEntryActionViewItem.js';
import { StatusBarAction } from '@/vs/workbench/contrib/scm/browser/util.js';

class StatusBarActionViewItem extends ActionViewItem {
    private readonly _commandTitle: string | undefined;

    constructor(action: StatusBarAction, options: IBaseActionViewItemOptions) {
        super(null, action, { ...options, icon: false, label: true });
        this._commandTitle = action.commandTitle;
    }

    override render(container: HTMLElement): void {
        container.classList.add('scm-status-bar-action');
        super.render(container);
    }

    protected override updateLabel(): void {
        if (this.options.label && this.label) {
            // Convert text nodes to span elements to enable
            // text overflow on the left hand side of the label
            const elements = renderLabelWithIcons(this._commandTitle ?? this.action.label).map((element) => {
                if (typeof element === 'string') {
                    const span = document.createElement('span');
                    span.textContent = element;
                    return span;
                }
                return element;
            });

            reset(this.label, ...elements);
        }
    }
}

export function getActionViewItemProvider(instaService: IInstantiationService): IActionViewItemProvider {
    return (action, options) => {
        if (action instanceof StatusBarAction) {
            return new StatusBarActionViewItem(action, options);
        }

        return createActionViewItem(instaService, action, options);
    };
}
