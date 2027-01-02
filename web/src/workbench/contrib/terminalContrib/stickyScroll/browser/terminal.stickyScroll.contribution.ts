/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '@/ui/features/terminalContrib/stickyScroll/media/stickyScroll.css';
import { localize, localize2 } from '@/nls.js';
import { MenuId } from '@/platform/actions/common/actions.js';
import { IConfigurationService } from '@/platform/configuration/common/configuration.js';
import { ContextKeyExpr } from '@/platform/contextkey/common/contextkey.js';

import { registerTerminalAction } from '@/workbench/contrib/terminal/browser/terminalActions.js';
import { registerTerminalContribution } from '@/workbench/contrib/terminal/browser/terminalExtensions.js';
import { TerminalStickyScrollSettingId } from '@/workbench/contrib/terminalContrib/stickyScroll/common/terminalStickyScrollConfiguration.js';
import { TerminalStickyScrollContribution } from '@/workbench/contrib/terminalContrib/stickyScroll/browser/terminalStickyScrollContribution.js';

// #region Terminal Contributions

registerTerminalContribution(TerminalStickyScrollContribution.ID, TerminalStickyScrollContribution);

// #endregion

// #region Actions

const enum TerminalStickyScrollCommandId {
    ToggleStickyScroll = 'workbench.action.terminal.toggleStickyScroll'
}

registerTerminalAction({
    id: TerminalStickyScrollCommandId.ToggleStickyScroll,
    title: localize2('workbench.action.terminal.toggleStickyScroll', 'Toggle Sticky Scroll'),
    toggled: {
        condition: ContextKeyExpr.equals(`config.${TerminalStickyScrollSettingId.Enabled}`, true),
        title: localize('stickyScroll', 'Sticky Scroll'),
        mnemonicTitle: localize({ key: 'miStickyScroll', comment: ['&& denotes a mnemonic'] }, '&&Sticky Scroll')
    },
    run: (c, accessor) => {
        const configurationService = accessor.get(IConfigurationService);
        const newValue = !configurationService.getValue(TerminalStickyScrollSettingId.Enabled);
        return configurationService.updateValue(TerminalStickyScrollSettingId.Enabled, newValue);
    },
    menu: [{ id: MenuId.TerminalStickyScrollContext }]
});

// #endregion

// #region Colors

import '@/workbench/contrib/terminalContrib/stickyScroll/browser/terminalStickyScrollColorRegistry.js';

// #endregion
