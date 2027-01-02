/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IAccessibleViewService } from '@/platform/accessibility/browser/accessibleView.js';
import { InstantiationType, registerSingleton } from '@/platform/instantiation/common/extensions.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/workbench/common/contributions.js';
import {
    AccessibleViewInformationService,
    IAccessibleViewInformationService
} from '@/workbench/services/accessibility/common/accessibleViewInformationService.js';
import { DiffEditorActiveAnnouncementContribution } from '@/workbench/contrib/accessibilitySignals/browser/openDiffEditorAnnouncement.js';
import { SaveAccessibilitySignalContribution } from '@/workbench/contrib/accessibilitySignals/browser/saveAccessibilitySignal.js';
import {
    registerAccessibilityConfiguration
} from '@/workbench/contrib/accessibility/browser/accessibilityConfiguration.js';
import { AccessibilityStatus } from '@/workbench/contrib/accessibility/browser/accessibilityStatus.js';
import { AccessibleViewService } from '@/workbench/contrib/accessibility/browser/accessibleViewService.js';
import { AccesibleViewContributions, AccesibleViewHelpContribution } from '@/workbench/contrib/accessibility/browser/accessibleViewContributions.js';
import { EditorAccessibilityHelpContribution } from '@/workbench/contrib/accessibility/browser/editorAccessibilityHelp.js';
import { ExtensionAccessibilityHelpDialogContribution } from '@/workbench/contrib/accessibility/browser/extensionAccesibilityHelp.contribution.js';
import { UnfocusedViewDimmingContribution } from '@/workbench/contrib/accessibility/browser/unfocusedViewDimmingContribution.js';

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
    DiffEditorActiveAnnouncementContribution.ID,
    DiffEditorActiveAnnouncementContribution,
    WorkbenchPhase.AfterRestored
);
