/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { IConfigurationNode } from '@vswork/platform/configuration/common/configurationRegistry.js';

import {
    defaultTerminalAccessibilityCommandsToSkipShell,
    TerminalAccessibilityCommandId
} from '@/vs/workbench/contrib/terminalContrib/accessibility/common/terminal.accessibility.js';
import { terminalAccessibilityConfiguration } from '@/vs/workbench/contrib/terminalContrib/accessibility/common/terminalAccessibilityConfiguration.js';
import { terminalAutoRepliesConfiguration } from '@/vs/workbench/contrib/terminalContrib/autoReplies/common/terminalAutoRepliesConfiguration.js';
import { terminalCommandGuideConfiguration } from '@/vs/workbench/contrib/terminalContrib/commandGuide/common/terminalCommandGuideConfiguration.js';
import { TerminalDeveloperCommandId } from '@/vs/workbench/contrib/terminalContrib/developer/common/terminal.developer.js';
import { defaultTerminalFindCommandToSkipShell } from '@/vs/workbench/contrib/terminalContrib/find/common/terminal.find.js';
import {
    defaultTerminalHistoryCommandsToSkipShell,
    terminalHistoryConfiguration
} from '@/vs/workbench/contrib/terminalContrib/history/common/terminal.history.js';
import { terminalInitialHintConfiguration } from '@/vs/workbench/contrib/terminalContrib/inlineHint/common/terminalInitialHintConfiguration.js';
import { terminalOscNotificationsConfiguration } from '@/vs/workbench/contrib/terminalContrib/notification/common/terminalNotificationConfiguration.js';
import { terminalResizeDimensionsOverlayConfiguration } from '@/vs/workbench/contrib/terminalContrib/resizeDimensionsOverlay/common/terminalResizeDimensionsOverlayConfiguration.js';
import {
    terminalStickyScrollConfiguration,
    TerminalStickyScrollSettingId
} from '@/vs/workbench/contrib/terminalContrib/stickyScroll/common/terminalStickyScrollConfiguration.js';
import { defaultTerminalSuggestCommandsToSkipShell } from '@/vs/workbench/contrib/terminalContrib/suggest/common/terminal.suggest.js';
import {
    terminalSuggestConfiguration,
    TerminalSuggestSettingId
} from '@/vs/workbench/contrib/terminalContrib/suggest/common/terminalSuggestConfiguration.js';
import { terminalTypeAheadConfiguration } from '@/vs/workbench/contrib/terminalContrib/typeAhead/common/terminalTypeAheadConfiguration.js';
import { terminalZoomConfiguration } from '@/vs/workbench/contrib/terminalContrib/zoom/common/terminal.zoom.js';

// HACK: Export some commands from `terminalContrib/` that are depended upon elsewhere. These are
// soft layer breakers between `terminal/` and `terminalContrib/` but there are difficulties in
// removing the dependency. These are explicitly defined here to avoid an eslint line override.
export const TerminalContribCommandId = {
    A11yFocusAccessibleBuffer: TerminalAccessibilityCommandId.FocusAccessibleBuffer,
    DeveloperRestartPtyHost: TerminalDeveloperCommandId.RestartPtyHost
} as const;
export type TerminalContribCommandId = (typeof TerminalContribCommandId)[keyof typeof TerminalContribCommandId];

// HACK: Export some settings from `terminalContrib/` that are depended upon elsewhere. These are
// soft layer breakers between `terminal/` and `terminalContrib/` but there are difficulties in
// removing the dependency. These are explicitly defined here to avoid an eslint line override.
export const TerminalContribSettingId = {
    StickyScrollEnabled: TerminalStickyScrollSettingId.Enabled,
    SuggestEnabled: TerminalSuggestSettingId.Enabled
} as const;
export type TerminalContribSettingId = (typeof TerminalContribSettingId)[keyof typeof TerminalContribSettingId];

// HACK: Export some context key strings from `terminalContrib/` that are depended upon elsewhere.
// These are soft layer breakers between `terminal/` and `terminalContrib/` but there are
// difficulties in removing the dependency. These are explicitly defined here to avoid an eslint
// line override.
export const enum TerminalContribContextKeyStrings {}

// Export configuration schemes from terminalContrib - this is an exception to the eslint rule since
// they need to be declared at part of the rest of the terminal configuration
export const terminalContribConfiguration: IConfigurationNode['properties'] = {
    ...terminalAccessibilityConfiguration,
    ...terminalAutoRepliesConfiguration,
    ...terminalInitialHintConfiguration,
    ...terminalCommandGuideConfiguration,
    ...terminalHistoryConfiguration,
    ...terminalOscNotificationsConfiguration,
    ...terminalResizeDimensionsOverlayConfiguration,
    ...terminalStickyScrollConfiguration,
    ...terminalSuggestConfiguration,
    ...terminalTypeAheadConfiguration,
    ...terminalZoomConfiguration
};

// Export commands to skip shell from terminalContrib - this is an exception to the eslint rule
// since they need to be included in the terminal module
export const defaultTerminalContribCommandsToSkipShell = [
    ...defaultTerminalAccessibilityCommandsToSkipShell,
    ...defaultTerminalFindCommandToSkipShell,
    ...defaultTerminalHistoryCommandsToSkipShell,
    ...defaultTerminalSuggestCommandsToSkipShell
];
