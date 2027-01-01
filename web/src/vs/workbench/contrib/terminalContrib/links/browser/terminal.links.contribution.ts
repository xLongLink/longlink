/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { localize2 } from '@vswork/core/nls.js';
import { AccessibleViewProviderId } from '@vswork/platform/accessibility/browser/accessibleView.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';

import {
    accessibleViewCurrentProviderId,
    accessibleViewIsShown
} from '@/vs/workbench/contrib/accessibility/browser/accessibilityConfiguration.js';
import { registerActiveInstanceAction } from '@/vs/workbench/contrib/terminal/browser/terminalActions.js';
import { registerTerminalContribution } from '@/vs/workbench/contrib/terminal/browser/terminalExtensions.js';
import { TerminalContextKeys } from '@/vs/workbench/contrib/terminal/common/terminalContextKey.js';
import { terminalStrings } from '@/vs/workbench/contrib/terminal/common/terminalStrings.js';
import { TerminalLinksCommandId } from '@/vs/workbench/contrib/terminalContrib/links/common/terminal.links.js';
import { ITerminalLinkProviderService } from '@/vs/workbench/contrib/terminalContrib/links/browser/links.js';
import { TerminalLinkContribution } from '@/vs/workbench/contrib/terminalContrib/links/browser/terminalLinkContribution.js';
import { TerminalLinkProviderService } from '@/vs/workbench/contrib/terminalContrib/links/browser/terminalLinkProviderService.js';

// #region Services

registerSingleton(ITerminalLinkProviderService, TerminalLinkProviderService, InstantiationType.Delayed);

// #endregion

registerTerminalContribution(TerminalLinkContribution.ID, TerminalLinkContribution, true);

// #region Actions

const category = terminalStrings.actionCategory;

registerActiveInstanceAction({
    id: TerminalLinksCommandId.OpenDetectedLink,
    title: localize2('workbench.action.terminal.openDetectedLink', 'Open Detected Link...'),
    f1: true,
    category,
    precondition: TerminalContextKeys.terminalHasBeenCreated,
    keybinding: [
        {
            primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyO,
            weight: KeybindingWeight.WorkbenchContrib + 1,
            when: TerminalContextKeys.focus
        },
        {
            primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyG,
            weight: KeybindingWeight.WorkbenchContrib + 1,
            when: ContextKeyExpr.and(
                accessibleViewIsShown,
                ContextKeyExpr.equals(accessibleViewCurrentProviderId.key, AccessibleViewProviderId.Terminal)
            )
        }
    ],
    run: (activeInstance) => TerminalLinkContribution.get(activeInstance)?.showLinkQuickpick()
});
registerActiveInstanceAction({
    id: TerminalLinksCommandId.OpenWebLink,
    title: localize2('workbench.action.terminal.openLastUrlLink', 'Open Last URL Link'),
    metadata: {
        description: localize2(
            'workbench.action.terminal.openLastUrlLink.description',
            'Opens the last detected URL/URI link in the terminal'
        )
    },
    f1: true,
    category,
    precondition: TerminalContextKeys.terminalHasBeenCreated,
    run: (activeInstance) => TerminalLinkContribution.get(activeInstance)?.openRecentLink('url')
});
registerActiveInstanceAction({
    id: TerminalLinksCommandId.OpenFileLink,
    title: localize2('workbench.action.terminal.openLastLocalFileLink', 'Open Last Local File Link'),
    f1: true,
    category,
    precondition: TerminalContextKeys.terminalHasBeenCreated,
    run: (activeInstance) => TerminalLinkContribution.get(activeInstance)?.openRecentLink('localFile')
});

// #endregion
