/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { EditorContributionInstantiation, registerEditorContribution } from '@/editor/browser/editorExtensions.js';
import { HoverParticipantRegistry } from '@/editor/contrib/hover/browser/hoverTypes.js';
import { InlayHintsController } from '@/editor/contrib/inlayHints/browser/inlayHintsController.js';
import { InlayHintsHover } from '@/editor/contrib/inlayHints/browser/inlayHintsHover.js';

registerEditorContribution(
    InlayHintsController.ID,
    InlayHintsController,
    EditorContributionInstantiation.AfterFirstRender
);
HoverParticipantRegistry.register(InlayHintsHover);
