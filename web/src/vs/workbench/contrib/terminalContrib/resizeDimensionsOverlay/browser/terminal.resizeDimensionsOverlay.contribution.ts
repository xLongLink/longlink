/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { timeout } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable, type IDisposable, MutableDisposable } from '@vswork/core/common/lifecycle.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import type { Terminal as RawXtermTerminal } from '@xterm/xterm';

import type { ITerminalContribution, IXtermTerminal } from '@/vs/workbench/contrib/terminal/browser/terminal.js';
import {
    type ITerminalContributionContext,
    registerTerminalContribution
} from '@/vs/workbench/contrib/terminal/browser/terminalExtensions.js';
import { TerminalResizeDimensionsOverlaySettingId } from '@/vs/workbench/contrib/terminalContrib/resizeDimensionsOverlay/common/terminalResizeDimensionsOverlayConfiguration.js';
import { TerminalResizeDimensionsOverlay } from '@/vs/workbench/contrib/terminalContrib/resizeDimensionsOverlay/browser/terminalResizeDimensionsOverlay.js';

class TerminalResizeDimensionsOverlayContribution extends Disposable implements ITerminalContribution {
    static readonly ID = 'terminal.resizeDimensionsOverlay';

    private readonly _overlay: MutableDisposable<IDisposable> = this._register(new MutableDisposable());

    constructor(
        private readonly _ctx: ITerminalContributionContext,
        @IConfigurationService
        private readonly _configurationService: IConfigurationService
    ) {
        super();
    }

    xtermOpen(xterm: IXtermTerminal & { raw: RawXtermTerminal }): void {
        // Initialize resize dimensions overlay
        this._ctx.processManager.ptyProcessReady
            .then(() => {
                // Wait a second to avoid resize events during startup like when opening a terminal or
                // when a terminal reconnects. Ideally we'd have an actual event to listen to here.
                timeout(1000)
                    .then(() => {
                        if (this._store.isDisposed) {
                            return;
                        }
                        this._updateOverlay(xterm);
                        this._register(
                            this._configurationService.onDidChangeConfiguration((e) => {
                                if (e.affectsConfiguration(TerminalResizeDimensionsOverlaySettingId.Enabled)) {
                                    this._updateOverlay(xterm);
                                }
                            })
                        );
                    })
                    .catch(onUnexpectedError);
            })
            .catch(onUnexpectedError);
    }

    private _updateOverlay(xterm: IXtermTerminal & { raw: RawXtermTerminal }): void {
        const enabled =
            this._configurationService.getValue<boolean>(TerminalResizeDimensionsOverlaySettingId.Enabled) !== false;
        if (enabled) {
            if (!this._overlay.value) {
                this._overlay.value = new TerminalResizeDimensionsOverlay(this._ctx.instance.domElement, xterm);
            }
        } else {
            this._overlay.clear();
        }
    }
}
registerTerminalContribution(
    TerminalResizeDimensionsOverlayContribution.ID,
    TerminalResizeDimensionsOverlayContribution
);
