/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { KeybindingsRegistry, KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';

import { ITerminalProfileResolverService, TerminalCommandId } from '@/vs/workbench/contrib/terminal/common/terminal.js';
import { TerminalContextKeys } from '@/vs/workbench/contrib/terminal/common/terminalContextKey.js';
import { BrowserTerminalProfileResolverService } from '@/vs/workbench/contrib/terminal/browser/terminalProfileResolverService.js';

registerSingleton(ITerminalProfileResolverService, BrowserTerminalProfileResolverService, InstantiationType.Delayed);

// Register standard external terminal keybinding as integrated terminal when in web as the
// external terminal is not available
KeybindingsRegistry.registerKeybindingRule({
    id: TerminalCommandId.New,
    weight: KeybindingWeight.WorkbenchContrib,
    when: TerminalContextKeys.notFocus,
    primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyC
});
