/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@vswork/core/common/lifecycle.js';
import * as nls from '@vswork/core/nls.js';
import { ToggleTabFocusModeAction } from '@vswork/editor/contrib/toggleTabFocusMode/browser/toggleTabFocusMode.js';
import {
    AccessibleViewProviderId,
    AccessibleViewType,
    IAccessibleViewContentProvider,
    IAccessibleViewOptions
} from '@vswork/platform/accessibility/browser/accessibleView.js';
import { IAccessibleViewImplementation } from '@vswork/platform/accessibility/browser/accessibleViewRegistry.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { IInstantiationService, ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';

import { AccessibilityVerbositySettingId } from '@/vs/workbench/contrib/accessibility/browser/accessibilityConfiguration.js';
import { CommentCommandId } from '@/vs/workbench/contrib/comments/common/commentCommandIds.js';
import { CommentContextKeys } from '@/vs/workbench/contrib/comments/common/commentContextKeys.js';
import { ctxCommentEditorFocused } from '@/vs/workbench/contrib/comments/browser/simpleCommentEditor.js';

export const CommentAccessibilityHelpNLS = {
    intro: nls.localize('intro', 'The editor contains commentable range(s). Some useful commands include:'),
    tabFocus: nls.localize(
        'introWidget',
        'This widget contains a text area, for composition of new comments, and actions, that can be tabbed to once tab moves focus mode has been enabled with the command Toggle Tab Key Moves Focus{0}.',
        `<keybinding:${ToggleTabFocusModeAction.ID}>`
    ),
    commentCommands: nls.localize('commentCommands', 'Some useful comment commands include:'),
    escape: nls.localize('escape', '- Dismiss Comment{0}.', `<keybinding:${CommentCommandId.Hide}>`),
    nextRange: nls.localize('next', '- Go to Next Commenting Range{0}.', `<keybinding:${CommentCommandId.NextRange}>`),
    previousRange: nls.localize(
        'previous',
        '- Go to Previous Commenting Range{0}.',
        `<keybinding:${CommentCommandId.PreviousRange}>`
    ),
    nextCommentThread: nls.localize(
        'nextCommentThreadKb',
        '- Go to Next Comment Thread{0}.',
        `<keybinding:${CommentCommandId.NextThread}>`
    ),
    previousCommentThread: nls.localize(
        'previousCommentThreadKb',
        '- Go to Previous Comment Thread{0}.',
        `<keybinding:${CommentCommandId.PreviousThread}>`
    ),
    nextCommentedRange: nls.localize(
        'nextCommentedRangeKb',
        '- Go to Next Commented Range{0}.',
        `<keybinding:${CommentCommandId.NextCommentedRange}>`
    ),
    previousCommentedRange: nls.localize(
        'previousCommentedRangeKb',
        '- Go to Previous Commented Range{0}.',
        `<keybinding:${CommentCommandId.PreviousCommentedRange}>`
    ),
    addComment: nls.localize(
        'addCommentNoKb',
        '- Add Comment on Current Selection{0}.',
        `<keybinding:${CommentCommandId.Add}>`
    ),
    submitComment: nls.localize('submitComment', '- Submit Comment{0}.', `<keybinding:${CommentCommandId.Submit}>`)
} as const;

export class CommentsAccessibilityHelpProvider extends Disposable implements IAccessibleViewContentProvider {
    id = AccessibleViewProviderId.Comments;
    verbositySettingKey: AccessibilityVerbositySettingId = AccessibilityVerbositySettingId.Comments;
    options: IAccessibleViewOptions = { type: AccessibleViewType.Help };
    private _element: HTMLElement | undefined;
    provideContent(): string {
        return [
            CommentAccessibilityHelpNLS.tabFocus,
            CommentAccessibilityHelpNLS.commentCommands,
            CommentAccessibilityHelpNLS.escape,
            CommentAccessibilityHelpNLS.addComment,
            CommentAccessibilityHelpNLS.submitComment,
            CommentAccessibilityHelpNLS.nextRange,
            CommentAccessibilityHelpNLS.previousRange
        ].join('\n');
    }
    onClose(): void {
        this._element?.focus();
    }
}

export class CommentsAccessibilityHelp implements IAccessibleViewImplementation {
    readonly priority = 110;
    readonly name = 'comments';
    readonly type = AccessibleViewType.Help;
    readonly when = ContextKeyExpr.or(ctxCommentEditorFocused, CommentContextKeys.commentFocused);
    getProvider(accessor: ServicesAccessor) {
        return accessor.get(IInstantiationService).createInstance(CommentsAccessibilityHelpProvider);
    }
}
