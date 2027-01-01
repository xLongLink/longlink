/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as nls from '@vswork/core/nls.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import {
    Extensions as QuickAccessExtensions,
    IQuickAccessRegistry
} from '@vswork/platform/quickinput/common/quickAccess.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { getQuickNavigateHandler } from '@/vs/workbench/browser/quickaccess.js';
import { registerTerminalAction } from '@/vs/workbench/contrib/terminal/browser/terminalActions.js';
import { TerminalContextKeys } from '@/vs/workbench/contrib/terminal/common/terminalContextKey.js';
import { TerminalQuickAccessProvider } from '@/vs/workbench/contrib/terminalContrib/quickAccess/browser/terminalQuickAccess.js';

const enum TerminalQuickAccessCommandId {
    QuickOpenTerm = 'workbench.action.quickOpenTerm'
}

const quickAccessRegistry = Registry.as<IQuickAccessRegistry>(QuickAccessExtensions.Quickaccess);
const inTerminalsPicker = 'inTerminalPicker';
quickAccessRegistry.registerQuickAccessProvider({
    ctor: TerminalQuickAccessProvider,
    prefix: TerminalQuickAccessProvider.PREFIX,
    contextKey: inTerminalsPicker,
    placeholder: nls.localize('tasksQuickAccessPlaceholder', 'Type the name of a terminal to open.'),
    helpEntries: [
        {
            description: nls.localize('tasksQuickAccessHelp', 'Show All Opened Terminals'),
            commandId: TerminalQuickAccessCommandId.QuickOpenTerm
        }
    ]
});
const quickAccessNavigateNextInTerminalPickerId = 'workbench.action.quickOpenNavigateNextInTerminalPicker';
CommandsRegistry.registerCommand({
    id: quickAccessNavigateNextInTerminalPickerId,
    handler: getQuickNavigateHandler(quickAccessNavigateNextInTerminalPickerId, true)
});
const quickAccessNavigatePreviousInTerminalPickerId = 'workbench.action.quickOpenNavigatePreviousInTerminalPicker';
CommandsRegistry.registerCommand({
    id: quickAccessNavigatePreviousInTerminalPickerId,
    handler: getQuickNavigateHandler(quickAccessNavigatePreviousInTerminalPickerId, false)
});

registerTerminalAction({
    id: TerminalQuickAccessCommandId.QuickOpenTerm,
    title: nls.localize2('quickAccessTerminal', 'Switch Active Terminal'),
    precondition: ContextKeyExpr.or(TerminalContextKeys.processSupported, TerminalContextKeys.terminalHasBeenCreated),
    run: (c, accessor) => accessor.get(IQuickInputService).quickAccess.show(TerminalQuickAccessProvider.PREFIX)
});
