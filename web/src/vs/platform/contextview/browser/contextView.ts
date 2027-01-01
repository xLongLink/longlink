/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IContextMenuDelegate } from '@vswork/core/browser/contextmenu.js';
import {
    AnchorAlignment,
    IContextViewProvider,
    IContextViewRenderContext,
    IDelegate
} from '@vswork/ui/base/contextview/contextview.js';
import { IAction } from '@vswork/core/common/actions.js';
import { Event } from '@vswork/core/common/event.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';

import { IMenuActionOptions, MenuId } from '@/vs/platform/actions/common/actions.js';
import { IContextKeyService } from '@/vs/platform/contextkey/common/contextkey.js';
import { createDecorator } from '@/vs/platform/instantiation/common/instantiation.js';

export const IContextViewService = createDecorator<IContextViewService>('contextViewService');

export interface IContextViewService extends IContextViewProvider {
    readonly _serviceBrand: undefined;

    showContextView(
        delegate: IContextViewDelegate,
        container?: HTMLElement,
        shadowRoot?: boolean,
        useWindowContainerForShadowRoot?: boolean
    ): IOpenContextView;
    hideContextView(data?: unknown): void;
    getContextViewElement(): HTMLElement;
    layout(): void;
    anchorAlignment?: AnchorAlignment;
}

export interface IContextViewDelegate extends IDelegate {
    onDOMEvent?(e: unknown, activeElement: HTMLElement): void;
    render(container: HTMLElement, context?: IContextViewRenderContext): IDisposable;

    /**
     * Host the view inside the container passed to `showContextView` (its owner)
     * as a popover in the top layer. Focus then stays inside the owner, and the
     * context view restores focus, isolates keys and dismisses on outside pointer
     * presses itself. Requires a container; falls back to a fixed position when
     * popovers are unavailable.
     */
    hostAsPopover?: boolean;
}

export interface IOpenContextView {
    close: () => void;
}

export const IContextMenuService = createDecorator<IContextMenuService>('contextMenuService');

export interface IContextMenuService {
    readonly _serviceBrand: undefined;

    readonly onDidShowContextMenu: Event<void>;
    readonly onDidHideContextMenu: Event<void>;

    showContextMenu(delegate: IContextMenuDelegate | IContextMenuMenuDelegate): void;
}

export type IContextMenuMenuDelegate = {
    /**
     * The MenuId that should be used to populate the context menu.
     */
    menuId?: MenuId;
    /**
     * Optional options how menu actions are invoked
     */
    menuActionOptions?: IMenuActionOptions;
    /**
     * Optional context key service which drives the given menu
     */
    contextKeyService?: IContextKeyService;

    /**
     * Optional getter for extra actions. They will be prepended to the menu actions.
     */
    getActions?(): IAction[];
} & Omit<IContextMenuDelegate, 'getActions'>;
