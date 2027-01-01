/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '@vswork/core/browser/dom.js';
import { StandardMouseEvent } from '@vswork/core/browser/mouseEvent.js';
import { ActionBar } from '@vswork/ui/base/actionbar/actionbar.js';
import { HoverStyle } from '@vswork/ui/base/hover/hover.js';
import { Action, ActionRunner } from '@vswork/core/common/actions.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Disposable, IDisposable, MutableDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { MarshalledId } from '@vswork/core/common/marshallingIds.js';
import * as strings from '@vswork/core/common/strings.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import * as nls from '@vswork/core/nls.js';
import { IRange } from '@vswork/editor/common/core/range.js';
import * as languages from '@vswork/editor/common/languages.js';
import { createActionViewItem } from '@vswork/platform/actions/browser/menuEntryActionViewItem.js';
import { IMenu, MenuItemAction, SubmenuItemAction } from '@vswork/platform/actions/common/actions.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { registerIcon } from '@vswork/platform/theme/common/iconRegistry.js';

import { MarshalledCommentThread } from '@/vs/workbench/common/comments.js';
import { CommentCommandId } from '@/vs/workbench/contrib/comments/common/commentCommandIds.js';
import { CommentMenus } from '@/vs/workbench/contrib/comments/browser/commentMenus.js';

const collapseIcon = registerIcon(
    'review-comment-collapse',
    Codicon.chevronUp,
    nls.localize('collapseIcon', 'Icon to collapse a review comment.')
);
const threadIcon = registerIcon(
    'review-comment-thread',
    Codicon.comment,
    nls.localize('threadIcon', 'Icon for a comment thread.')
);
const COLLAPSE_ACTION_CLASS = 'expand-review-action ' + ThemeIcon.asClassName(collapseIcon);
const DELETE_ACTION_CLASS = 'expand-review-action ' + ThemeIcon.asClassName(Codicon.trashcan);

function threadHasComments(
    comments: ReadonlyArray<languages.Comment> | undefined
): comments is ReadonlyArray<languages.Comment> {
    return !!comments && comments.length > 0;
}

/**
 * Overrides how the action that collapses the comment thread is presented.
 */
export interface ICommentThreadCollapseActionPresentation {
    readonly label: string;
    readonly icon: ThemeIcon;
}

export class CommentThreadHeader<T = IRange> extends Disposable {
    private _headElement: HTMLElement;
    private _titleElement!: HTMLElement;
    private _headingLabel!: HTMLElement;
    private _actionsContainer!: HTMLElement;
    private _actionbarWidget!: ActionBar;
    private _collapseAction!: Action;
    private _contextMenuActionRunner: ActionRunner | undefined;

    get domNode(): HTMLElement {
        return this._headElement;
    }

    constructor(
        container: HTMLElement,
        private _delegate: { collapse: () => void; collapseAction?: ICommentThreadCollapseActionPresentation },
        private _commentMenus: CommentMenus,
        private _commentThread: languages.CommentThread<T>,
        private readonly _defaultTitle: string | undefined,
        private readonly _showTitleIcon: boolean | undefined,
        @IContextKeyService private readonly _contextKeyService: IContextKeyService,
        @IInstantiationService
        private readonly _instantiationService: IInstantiationService,
        @IContextMenuService
        private readonly _contextMenuService: IContextMenuService,
        @IHoverService private readonly _hoverService: IHoverService
    ) {
        super();
        this._headElement = dom.$('.head');
        container.appendChild(this._headElement);
        this._register(toDisposable(() => this._headElement.remove()));
        this._fillHead();
    }

    protected _fillHead(): void {
        this._titleElement = dom.append(this._headElement, dom.$('.review-title'));

        if (this._showTitleIcon) {
            const icon = dom.append(this._titleElement, dom.$('span.comment-thread-title-icon.codicon'));
            icon.classList.add(...ThemeIcon.asClassNameArray(threadIcon));
            icon.setAttribute('aria-hidden', 'true');
        }
        this._headingLabel = dom.append(this._titleElement, dom.$('span.filename'));
        this.createThreadLabel();
        if (this._showTitleIcon) {
            this._register(
                this._hoverService.setupDelayedHover(this._headingLabel, () => ({
                    content:
                        this._headingLabel.scrollWidth > this._headingLabel.clientWidth
                            ? (this._headingLabel.getAttribute('aria-label') ?? '')
                            : '',
                    style: HoverStyle.Pointer
                }))
            );
        }

        this._actionsContainer = dom.append(this._headElement, dom.$('.review-actions'));
        this._actionbarWidget = new ActionBar(this._actionsContainer, {
            actionViewItemProvider: createActionViewItem.bind(undefined, this._instantiationService)
        });

        this._register(this._actionbarWidget);

        const collapseActionClass = this._delegate.collapseAction
            ? 'expand-review-action ' + ThemeIcon.asClassName(this._delegate.collapseAction.icon)
            : COLLAPSE_ACTION_CLASS;
        const collapseClass = threadHasComments(this._commentThread.comments)
            ? collapseActionClass
            : DELETE_ACTION_CLASS;
        this._collapseAction = this._register(
            new Action(
                CommentCommandId.Hide,
                this._delegate.collapseAction?.label ?? nls.localize('label.collapse', 'Collapse'),
                collapseClass,
                true,
                () => this._delegate.collapse()
            )
        );
        if (!threadHasComments(this._commentThread.comments)) {
            const commentsChanged: MutableDisposable<IDisposable> = this._register(new MutableDisposable());
            commentsChanged.value = this._commentThread.onDidChangeComments(() => {
                if (threadHasComments(this._commentThread.comments)) {
                    this._collapseAction.class = collapseActionClass;
                    commentsChanged.clear();
                }
            });
        }

        const menu = this._commentMenus.getCommentThreadTitleActions(this._contextKeyService);
        this._register(menu);
        this.setActionBarActions(menu);

        this._register(menu);
        this._register(
            menu.onDidChange((_e) => {
                this.setActionBarActions(menu);
            })
        );

        this._register(
            dom.addDisposableListener(this._headElement, dom.EventType.CONTEXT_MENU, (e) => {
                return this.onContextMenu(e);
            })
        );

        this._actionbarWidget.context = this._commentThread;
    }

    private setActionBarActions(menu: IMenu): void {
        const groups = menu
            .getActions({ shouldForwardArgs: true })
            .reduce((r, [, actions]) => [...r, ...actions], <(MenuItemAction | SubmenuItemAction)[]>[]);
        this._actionbarWidget.clear();
        this._actionbarWidget.push([...groups, this._collapseAction], { label: false, icon: true });
    }

    updateCommentThread(commentThread: languages.CommentThread<T>) {
        this._commentThread = commentThread;

        this._actionbarWidget.context = this._commentThread;
        this.createThreadLabel();
    }

    createThreadLabel() {
        const hasComments = threadHasComments(this._commentThread.comments);
        const label =
            this._commentThread.label ||
            (hasComments ? this._defaultTitle : nls.localize('startThread', 'Start discussion'));

        this._headingLabel.textContent = label ? strings.escape(label) : '';
        if (label) {
            this._headingLabel.setAttribute('aria-label', label);
        } else {
            this._headingLabel.removeAttribute('aria-label');
        }
    }

    updateHeight(headHeight: number) {
        this._headElement.style.height = `${headHeight}px`;
        this._headElement.style.lineHeight = this._headElement.style.height;
    }

    /**
     * Measures the width the header needs to show all of its actions, and the width that also shows its whole title.
     */
    measureWidths(): { minimum: number; natural: number } {
        const targetWindow = dom.getWindow(this._headElement);
        const titleStyle = targetWindow.getComputedStyle(this._titleElement);
        const actionsStyle = targetWindow.getComputedStyle(this._actionsContainer);
        const minimum =
            (parseFloat(titleStyle.marginLeft) || 0) +
            (parseFloat(titleStyle.marginRight) || 0) +
            (parseFloat(actionsStyle.paddingLeft) || 0) +
            this._actionbarWidget.domNode.offsetWidth +
            (parseFloat(actionsStyle.paddingRight) || 0);
        // The title is cut off with an ellipsis when it doesn't fit.
        const clippedWidth = Math.max(0, this._headingLabel.scrollWidth - this._headingLabel.clientWidth);
        return { minimum, natural: minimum + this._titleElement.scrollWidth + clippedWidth };
    }

    private onContextMenu(e: MouseEvent) {
        const actions = this._commentMenus.getCommentThreadTitleContextActions(this._contextKeyService);
        if (!actions.length) {
            return;
        }
        const event = new StandardMouseEvent(dom.getWindow(this._headElement), e);
        if (!this._contextMenuActionRunner) {
            this._contextMenuActionRunner = this._register(new ActionRunner());
        }
        this._contextMenuService.showContextMenu({
            getAnchor: () => event,
            getActions: () => actions,
            actionRunner: this._contextMenuActionRunner,
            getActionsContext: (): MarshalledCommentThread => {
                return {
                    commentControlHandle: this._commentThread.controllerHandle,
                    commentThreadHandle: this._commentThread.commentThreadHandle,
                    $mid: MarshalledId.CommentThread
                };
            }
        });
    }
}
