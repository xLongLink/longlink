/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '@vswork/core/browser/dom.js';
import { IAction } from '@vswork/core/common/actions.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { MarshalledId } from '@vswork/core/common/marshallingIds.js';
import { IRange } from '@vswork/editor/common/core/range.js';
import * as languages from '@vswork/editor/common/languages.js';
import { IMenu, SubmenuItemAction } from '@vswork/platform/actions/common/actions.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';

import { ICellRange } from '@/vs/workbench/contrib/notebook/common/notebookRange.js';
import { CommentFormActions } from '@/vs/workbench/contrib/comments/browser/commentFormActions.js';
import { CommentMenus } from '@/vs/workbench/contrib/comments/browser/commentMenus.js';
import { ICommentService } from '@/vs/workbench/contrib/comments/browser/commentService.js';

export class CommentThreadAdditionalActions<T extends IRange | ICellRange> extends Disposable {
    private _container: HTMLElement | null;
    private _buttonBar: HTMLElement | null;
    private _commentFormActions!: CommentFormActions;

    get domNode(): HTMLElement | null {
        return this._container;
    }

    constructor(
        private readonly _owner: string,
        container: HTMLElement,
        private _commentThread: languages.CommentThread<T>,
        private _contextKeyService: IContextKeyService,
        private _commentMenus: CommentMenus,
        private _actionRunDelegate: (() => void) | null,
        @IKeybindingService private _keybindingService: IKeybindingService,
        @IContextMenuService private _contextMenuService: IContextMenuService,
        @ICommentService private readonly _commentService: ICommentService
    ) {
        super();

        this._container = dom.append(container, dom.$('.comment-additional-actions'));
        dom.append(this._container, dom.$('.section-separator'));

        this._buttonBar = dom.append(this._container, dom.$('.button-bar'));
        this._createAdditionalActions(this._buttonBar);
    }

    private _showMenu() {
        this._container?.classList.remove('hidden');
    }

    /**
     * Measures the width the buttons need, which don't wrap.
     */
    measureWidth(): number {
        if (!this._container || !this._buttonBar || this._container.classList.contains('hidden')) {
            return 0;
        }
        let width = 0;
        for (const button of this._buttonBar.children) {
            width += dom.isHTMLElement(button) ? dom.getTotalWidth(button) : 0;
        }
        const style = dom.getWindow(this._container).getComputedStyle(this._container);
        return (parseFloat(style.marginLeft) || 0) + width + (parseFloat(style.marginRight) || 0);
    }

    private _hideMenu() {
        this._container?.classList.add('hidden');
    }

    private _enableDisableMenu(menu: IMenu) {
        const groups = menu.getActions({ shouldForwardArgs: true });

        // Show the menu if at least one action is enabled.
        for (const group of groups) {
            const [, actions] = group;
            for (const action of actions) {
                if (action.enabled) {
                    this._showMenu();
                    return;
                }

                for (const subAction of (action as SubmenuItemAction).actions ?? []) {
                    if (subAction.enabled) {
                        this._showMenu();
                        return;
                    }
                }
            }
        }

        this._hideMenu();
    }

    private _createAdditionalActions(container: HTMLElement) {
        const menu = this._commentMenus.getCommentThreadAdditionalActions(this._contextKeyService);
        this._register(menu);
        this._register(
            menu.onDidChange(() => {
                this._commentFormActions.setActions(menu, /*hasOnlySecondaryActions*/ true);
                this._enableDisableMenu(menu);
            })
        );

        this._commentFormActions = new CommentFormActions(
            this._keybindingService,
            this._contextKeyService,
            this._contextMenuService,
            container,
            (action: IAction) => {
                this._actionRunDelegate?.();

                this._commentService.logCommentAction(
                    this._owner,
                    'threadAction',
                    this._commentThread.comments?.length ?? 0
                );
                action.run({ thread: this._commentThread, $mid: MarshalledId.CommentThreadInstance });
                return Promise.resolve();
            },
            4,
            true
        );

        this._register(this._commentFormActions);
        this._commentFormActions.setActions(menu, /*hasOnlySecondaryActions*/ true);
        this._enableDisableMenu(menu);
    }
}
