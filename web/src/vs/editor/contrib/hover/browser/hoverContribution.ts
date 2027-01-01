/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { editorHoverBorder } from '@vswork/platform/theme/common/colorRegistry.js';
import { registerThemingParticipant } from '@vswork/platform/theme/common/themeService.js';

import {
    EditorContributionInstantiation,
    registerEditorAction,
    registerEditorContribution
} from '@/vs/editor/browser/editorExtensions.js';
import { ContentHoverController } from '@/vs/editor/contrib/hover/browser/contentHoverController.js';
import { GlyphHoverController } from '@/vs/editor/contrib/hover/browser/glyphHoverController.js';
import { HIDE_LONG_LINE_WARNING_HOVER_ACTION_ID } from '@/vs/editor/contrib/hover/browser/hoverActionIds.js';
import {
    DecreaseHoverVerbosityLevel,
    GoToBottomHoverAction,
    GoToTopHoverAction,
    HideContentHoverAction,
    IncreaseHoverVerbosityLevel,
    PageDownHoverAction,
    PageUpHoverAction,
    ScrollDownHoverAction,
    ScrollLeftHoverAction,
    ScrollRightHoverAction,
    ScrollUpHoverAction,
    ShowDefinitionPreviewHoverAction,
    ShowOrFocusHoverAction
} from '@/vs/editor/contrib/hover/browser/hoverActions.js';
import { HoverParticipantRegistry } from '@/vs/editor/contrib/hover/browser/hoverTypes.js';
import { MarkdownHoverParticipant } from '@/vs/editor/contrib/hover/browser/markdownHoverParticipant.js';
import { MarkerHoverParticipant } from '@/vs/editor/contrib/hover/browser/markerHoverParticipant.js';
import '@/vs/editor/contrib/hover/browser/hover.css';
import { AccessibleViewRegistry } from '@vswork/platform/accessibility/browser/accessibleViewRegistry.js';

import { ExtHoverAccessibleView, HoverAccessibilityHelp, HoverAccessibleView } from '@/vs/editor/contrib/hover/browser/hoverAccessibleViews.js';

registerEditorContribution(
    ContentHoverController.ID,
    ContentHoverController,
    EditorContributionInstantiation.BeforeFirstInteraction
);
registerEditorContribution(
    GlyphHoverController.ID,
    GlyphHoverController,
    EditorContributionInstantiation.BeforeFirstInteraction
);
registerEditorAction(ShowOrFocusHoverAction);
registerEditorAction(ShowDefinitionPreviewHoverAction);
registerEditorAction(HideContentHoverAction);
registerEditorAction(ScrollUpHoverAction);
registerEditorAction(ScrollDownHoverAction);
registerEditorAction(ScrollLeftHoverAction);
registerEditorAction(ScrollRightHoverAction);
registerEditorAction(PageUpHoverAction);
registerEditorAction(PageDownHoverAction);
registerEditorAction(GoToTopHoverAction);
registerEditorAction(GoToBottomHoverAction);
registerEditorAction(IncreaseHoverVerbosityLevel);
registerEditorAction(DecreaseHoverVerbosityLevel);
HoverParticipantRegistry.register(MarkdownHoverParticipant);
HoverParticipantRegistry.register(MarkerHoverParticipant);
CommandsRegistry.registerCommand(HIDE_LONG_LINE_WARNING_HOVER_ACTION_ID, (accessor) => {
    accessor
        .get(IConfigurationService)
        .updateValue('editor.hover.showLongLineWarning', false)
        ?.catch(onUnexpectedError);
});

// theming
registerThemingParticipant((theme, collector) => {
    const hoverBorder = theme.getColor(editorHoverBorder);
    if (hoverBorder) {
        collector.addRule(
            `.monaco-editor .monaco-hover .hover-row:not(:first-child):not(:empty) { border-top: 1px solid ${hoverBorder.transparent(0.5).toString()}; }`
        );
        collector.addRule(
            `.monaco-editor .monaco-hover hr { border-top: 1px solid ${hoverBorder.transparent(0.5).toString()}; }`
        );
        collector.addRule(
            `.monaco-editor .monaco-hover hr { border-bottom: 0px solid ${hoverBorder.transparent(0.5).toString()}; }`
        );
    }
});
AccessibleViewRegistry.register(new HoverAccessibleView());
AccessibleViewRegistry.register(new HoverAccessibilityHelp());
AccessibleViewRegistry.register(new ExtHoverAccessibleView());
