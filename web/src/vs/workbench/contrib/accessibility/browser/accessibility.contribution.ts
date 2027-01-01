/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IAccessibleViewService } from '@vswork/platform/accessibility/browser/accessibleView.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import {
    AccessibleViewInformationService,
    IAccessibleViewInformationService
} from '@/vs/workbench/services/accessibility/common/accessibleViewInformationService.js';
import { DiffEditorActiveAnnouncementContribution } from '@/vs/workbench/contrib/accessibilitySignals/browser/openDiffEditorAnnouncement.js';
import { SaveAccessibilitySignalContribution } from '@/vs/workbench/contrib/accessibilitySignals/browser/saveAccessibilitySignal.js';
import { SpeechAccessibilitySignalContribution } from '@/vs/workbench/contrib/speech/browser/speechAccessibilitySignal.js';
import {
    DynamicSpeechAccessibilityConfiguration,
    registerAccessibilityConfiguration
} from '@/vs/workbench/contrib/accessibility/browser/accessibilityConfiguration.js';
import { AccessibilityStatus } from '@/vs/workbench/contrib/accessibility/browser/accessibilityStatus.js';
import { AccessibleViewService } from '@/vs/workbench/contrib/accessibility/browser/accessibleView.js';
import { AccesibleViewContributions, AccesibleViewHelpContribution } from '@/vs/workbench/contrib/accessibility/browser/accessibleViewContributions.js';
import { EditorAccessibilityHelpContribution } from '@/vs/workbench/contrib/accessibility/browser/editorAccessibilityHelp.js';
import { ExtensionAccessibilityHelpDialogContribution } from '@/vs/workbench/contrib/accessibility/browser/extensionAccesibilityHelp.contribution.js';
import { UnfocusedViewDimmingContribution } from '@/vs/workbench/contrib/accessibility/browser/unfocusedViewDimmingContribution.js';

registerAccessibilityConfiguration();
registerSingleton(IAccessibleViewService, AccessibleViewService, InstantiationType.Delayed);
registerSingleton(IAccessibleViewInformationService, AccessibleViewInformationService, InstantiationType.Delayed);

registerWorkbenchContribution2(
    EditorAccessibilityHelpContribution.ID,
    EditorAccessibilityHelpContribution,
    WorkbenchPhase.Eventually
);
registerWorkbenchContribution2(
    UnfocusedViewDimmingContribution.ID,
    UnfocusedViewDimmingContribution,
    WorkbenchPhase.AfterRestored
);

registerWorkbenchContribution2(
    AccesibleViewHelpContribution.ID,
    AccesibleViewHelpContribution,
    WorkbenchPhase.Eventually
);
registerWorkbenchContribution2(AccesibleViewContributions.ID, AccesibleViewContributions, WorkbenchPhase.Eventually);

registerWorkbenchContribution2(AccessibilityStatus.ID, AccessibilityStatus, WorkbenchPhase.BlockRestore);
registerWorkbenchContribution2(
    ExtensionAccessibilityHelpDialogContribution.ID,
    ExtensionAccessibilityHelpDialogContribution,
    WorkbenchPhase.BlockRestore
);
registerWorkbenchContribution2(
    SaveAccessibilitySignalContribution.ID,
    SaveAccessibilitySignalContribution,
    WorkbenchPhase.AfterRestored
);
registerWorkbenchContribution2(
    SpeechAccessibilitySignalContribution.ID,
    SpeechAccessibilitySignalContribution,
    WorkbenchPhase.AfterRestored
);
registerWorkbenchContribution2(
    DiffEditorActiveAnnouncementContribution.ID,
    DiffEditorActiveAnnouncementContribution,
    WorkbenchPhase.AfterRestored
);
registerWorkbenchContribution2(
    DynamicSpeechAccessibilityConfiguration.ID,
    DynamicSpeechAccessibilityConfiguration,
    WorkbenchPhase.AfterRestored
);
