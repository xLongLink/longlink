/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IAccessibleViewService } from '@vswork/platform/accessibility/browser/accessibleView.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import {
    AccessibleViewInformationService,
    IAccessibleViewInformationService
} from '../../../services/accessibility/common/accessibleViewInformationService.js';
import { DiffEditorActiveAnnouncementContribution } from '../../accessibilitySignals/browser/openDiffEditorAnnouncement.js';
import { SaveAccessibilitySignalContribution } from '../../accessibilitySignals/browser/saveAccessibilitySignal.js';
import { SpeechAccessibilitySignalContribution } from '../../speech/browser/speechAccessibilitySignal.js';
import {
    DynamicSpeechAccessibilityConfiguration,
    registerAccessibilityConfiguration
} from './accessibilityConfiguration.js';
import { AccessibilityStatus } from './accessibilityStatus.js';
import { AccessibleViewService } from './accessibleView.js';
import { AccesibleViewContributions, AccesibleViewHelpContribution } from './accessibleViewContributions.js';
import { EditorAccessibilityHelpContribution } from './editorAccessibilityHelp.js';
import { ExtensionAccessibilityHelpDialogContribution } from './extensionAccesibilityHelp.contribution.js';
import { UnfocusedViewDimmingContribution } from './unfocusedViewDimmingContribution.js';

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
