/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    AccessibilitySignalService,
    IAccessibilitySignalService
} from '@vswork/platform/accessibilitySignal/browser/accessibilitySignalService.js';
import { registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { wrapInReloadableClass0 } from '@vswork/platform/observable/common/wrapInReloadableClass.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { ShowAccessibilityAnnouncementHelp, ShowSignalSoundHelp } from '@/vs/workbench/contrib/accessibilitySignals/browser/commands.js';
import { EditorTextPropertySignalsContribution } from '@/vs/workbench/contrib/accessibilitySignals/browser/editorTextPropertySignalsContribution.js';

registerSingleton(IAccessibilitySignalService, AccessibilitySignalService, InstantiationType.Delayed);

registerWorkbenchContribution2(
    'EditorTextPropertySignalsContribution',
    wrapInReloadableClass0(() => EditorTextPropertySignalsContribution),
    WorkbenchPhase.AfterRestored
);

registerAction2(ShowSignalSoundHelp);
registerAction2(ShowAccessibilityAnnouncementHelp);
