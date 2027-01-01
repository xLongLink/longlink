/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getWindow } from '@vswork/core/browser/dom.js';
import {
    ContextView,
    ContextViewDOMPosition,
    IContextViewProvider
} from '@vswork/ui/base/contextview/contextview.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';

import { ILayoutService } from '@/vs/platform/layout/browser/layoutService.js';
import { IContextViewDelegate, IContextViewService, IOpenContextView } from '@/vs/platform/contextview/browser/contextView.js';

export class ContextViewHandler extends Disposable implements IContextViewProvider {
    private openContextView: IOpenContextView | undefined;
    protected readonly contextView: ContextView;

    constructor(@ILayoutService private readonly layoutService: ILayoutService) {
        super();

        this.contextView = this._register(
            new ContextView(this.layoutService.mainContainer, ContextViewDOMPosition.ABSOLUTE, {
                getFallbackContainer: (owner) => this.layoutService.getContainer(getWindow(owner))
            })
        );

        this.layout();
        this._register(layoutService.onDidLayoutContainer(() => this.layout()));
    }

    // ContextView

    showContextView(
        delegate: IContextViewDelegate,
        container?: HTMLElement,
        shadowRoot?: boolean,
        useWindowContainerForShadowRoot?: boolean
    ): IOpenContextView {
        let domPosition: ContextViewDOMPosition;
        if (container && delegate.hostAsPopover && !useWindowContainerForShadowRoot) {
            domPosition = shadowRoot ? ContextViewDOMPosition.POPOVER_SHADOW : ContextViewDOMPosition.POPOVER;
        } else if (container) {
            if (container === this.layoutService.getContainer(getWindow(container))) {
                domPosition = ContextViewDOMPosition.ABSOLUTE;
            } else if (shadowRoot) {
                domPosition = ContextViewDOMPosition.FIXED_SHADOW;
            } else {
                domPosition = ContextViewDOMPosition.FIXED;
            }
        } else {
            domPosition = ContextViewDOMPosition.ABSOLUTE;
        }

        const contextViewContainer =
            useWindowContainerForShadowRoot && container
                ? this.layoutService.getContainer(getWindow(container))
                : (container ?? this.layoutService.activeContainer);
        this.contextView.setContainer(contextViewContainer, domPosition);

        this.contextView.show(delegate);

        const openContextView: IOpenContextView = {
            close: () => {
                if (this.openContextView === openContextView) {
                    this.hideContextView();
                }
            }
        };

        this.openContextView = openContextView;
        return openContextView;
    }

    layout(): void {
        this.contextView.layout();
    }

    hideContextView(data?: unknown): void {
        this.contextView.hide(data);
        this.openContextView = undefined;
    }
}

export class ContextViewService extends ContextViewHandler implements IContextViewService {
    declare readonly _serviceBrand: undefined;

    getContextViewElement(): HTMLElement {
        return this.contextView.getViewElement();
    }
}
