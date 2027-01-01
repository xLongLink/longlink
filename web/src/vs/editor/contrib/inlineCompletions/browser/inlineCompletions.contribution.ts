/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { AccessibleViewRegistry } from '@vswork/platform/accessibility/browser/accessibleViewRegistry.js';
import { registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { wrapInHotClass1 } from '@vswork/platform/observable/common/wrapInHotClass.js';

import {
    EditorContributionInstantiation,
    registerEditorAction,
    registerEditorContribution
} from '@/vs/editor/browser/editorExtensions.js';
import {
    CancelSnoozeInlineCompletion,
    SnoozeInlineCompletion
} from '@/vs/editor/browser/services/inlineCompletionsService.js';
import { HoverParticipantRegistry } from '@/vs/editor/contrib/hover/browser/hoverTypes.js';
import {
    AcceptInlineCompletion,
    AcceptInlineCompletionAlternativeAction,
    AcceptNextLineOfInlineCompletion,
    AcceptNextWordOfInlineCompletion,
    DevExtractReproSample,
    HideInlineCompletion,
    JumpToNextInlineEdit,
    ShowNextInlineSuggestionAction,
    ShowPreviousInlineSuggestionAction,
    ToggleAlwaysShowInlineSuggestionToolbar,
    ToggleInlineCompletionShowCollapsed,
    TriggerInlineSuggestionAction
} from '@/vs/editor/contrib/inlineCompletions/browser/controller/commands.js';
import { InlineCompletionsController } from '@/vs/editor/contrib/inlineCompletions/browser/controller/inlineCompletionsController.js';
import { InlineCompletionsHoverParticipant } from '@/vs/editor/contrib/inlineCompletions/browser/hintsWidget/hoverParticipant.js';
import { InlineCompletionsAccessibleView } from '@/vs/editor/contrib/inlineCompletions/browser/inlineCompletionsAccessibleView.js';

registerEditorContribution(
    InlineCompletionsController.ID,
    wrapInHotClass1(InlineCompletionsController.hot),
    EditorContributionInstantiation.Eventually
);

registerEditorAction(TriggerInlineSuggestionAction);
registerEditorAction(ShowNextInlineSuggestionAction);
registerEditorAction(ShowPreviousInlineSuggestionAction);
registerEditorAction(AcceptNextWordOfInlineCompletion);
registerEditorAction(AcceptNextLineOfInlineCompletion);
registerEditorAction(AcceptInlineCompletion);
registerEditorAction(AcceptInlineCompletionAlternativeAction);
registerEditorAction(ToggleInlineCompletionShowCollapsed);
registerEditorAction(HideInlineCompletion);
registerEditorAction(JumpToNextInlineEdit);
registerAction2(ToggleAlwaysShowInlineSuggestionToolbar);
registerEditorAction(DevExtractReproSample);
registerAction2(SnoozeInlineCompletion);
registerAction2(CancelSnoozeInlineCompletion);

HoverParticipantRegistry.register(InlineCompletionsHoverParticipant);
AccessibleViewRegistry.register(new InlineCompletionsAccessibleView());
