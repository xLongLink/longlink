/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import type { Terminal as RawXtermTerminal } from '@xterm/xterm';

import { ITerminalContribution, ITerminalInstance, IXtermTerminal } from '@/vs/workbench/contrib/terminal/browser/terminal.js';
import {
    type ITerminalContributionContext,
    registerTerminalContribution
} from '@/vs/workbench/contrib/terminal/browser/terminalExtensions.js';
import { TERMINAL_CONFIG_SECTION } from '@/vs/workbench/contrib/terminal/common/terminal.js';
import {
    type ITerminalTypeAheadConfiguration,
    TerminalTypeAheadSettingId
} from '@/vs/workbench/contrib/terminalContrib/typeAhead/common/terminalTypeAheadConfiguration.js';
import { TypeAheadAddon } from '@/vs/workbench/contrib/terminalContrib/typeAhead/browser/terminalTypeAheadAddon.js';

class TerminalTypeAheadContribution extends DisposableStore implements ITerminalContribution {
    static readonly ID = 'terminal.typeAhead';

    static get(instance: ITerminalInstance): TerminalTypeAheadContribution | null {
        return instance.getContribution<TerminalTypeAheadContribution>(TerminalTypeAheadContribution.ID);
    }

    private _addon: TypeAheadAddon | undefined;

    constructor(
        private readonly _ctx: ITerminalContributionContext,
        @IConfigurationService
        private readonly _configurationService: IConfigurationService,
        @IInstantiationService
        private readonly _instantiationService: IInstantiationService
    ) {
        super();
        this.add(toDisposable(() => this._addon?.dispose()));
    }

    xtermReady(xterm: IXtermTerminal & { raw: RawXtermTerminal }): void {
        this._loadTypeAheadAddon(xterm.raw);
        this.add(
            this._configurationService.onDidChangeConfiguration((e) => {
                if (e.affectsConfiguration(TerminalTypeAheadSettingId.LocalEchoEnabled)) {
                    this._loadTypeAheadAddon(xterm.raw);
                }
            })
        );

        // Reset the addon when the terminal launches or relaunches
        this.add(
            this._ctx.processManager.onProcessReady(() => {
                this._addon?.reset();
            })
        );
    }

    private _loadTypeAheadAddon(xterm: RawXtermTerminal): void {
        const isRemote =
            !!this._ctx.processManager.remoteAuthority || !!this._ctx.instance.shellLaunchConfig.isRemotePty;
        const enabled =
            this._configurationService.getValue<ITerminalTypeAheadConfiguration>(
                TERMINAL_CONFIG_SECTION
            ).localEchoEnabled;
        if (enabled === 'off' || (enabled === 'auto' && !isRemote)) {
            this._addon?.dispose();
            this._addon = undefined;
            return;
        }
        if (this._addon) {
            return;
        }
        if (enabled === 'on' || (enabled === 'auto' && isRemote)) {
            this._addon = this._instantiationService.createInstance(TypeAheadAddon, this._ctx.processManager);
            xterm.loadAddon(this._addon);
        }
    }
}

registerTerminalContribution(TerminalTypeAheadContribution.ID, TerminalTypeAheadContribution);
