/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { IDecoration, Terminal as RawXtermTerminal } from '@xterm/xterm';

import { Event } from '@/base/common/event.js';
import { Disposable, DisposableStore } from '@/base/common/lifecycle.js';
import { IConfigurationService } from '@/platform/configuration/common/configuration.js';
import { IInstantiationService } from '@/platform/instantiation/common/instantiation.js';
import {
    ICommandDetectionCapability,
    TerminalCapability
} from '@/platform/terminal/common/capabilities/capabilities.js';
import { TerminalInitialHintWidget } from '@/ui/features/terminalContrib/inlineHint/terminalInitialHintWidget.js';
import {
    ITerminalConfigurationService,
    ITerminalContribution,
    IXtermTerminal
} from '@/workbench/contrib/terminal/browser/terminal.js';
import {
    ITerminalContributionContext,
    registerTerminalContribution
} from '@/workbench/contrib/terminal/browser/terminalExtensions.js';
import { TerminalInitialHintSettingId } from '@/workbench/contrib/terminalContrib/inlineHint/common/terminalInitialHintConfiguration.js';

type OpenTerminal = IXtermTerminal & { raw: RawXtermTerminal };

export class TerminalInitialHintContribution extends Disposable implements ITerminalContribution {
    static readonly ID = 'terminal.initialHint';

    constructor(
        private readonly _ctx: ITerminalContributionContext,
        @IConfigurationService private readonly _configurationService: IConfigurationService,
        @IInstantiationService private readonly _instantiationService: IInstantiationService,
        @ITerminalConfigurationService private readonly _terminalConfigurationService: ITerminalConfigurationService
    ) {
        super();
    }

    xtermOpen(xterm: OpenTerminal): void {
        const { shellLaunchConfig, capabilities } = this._ctx.instance;
        if (
            shellLaunchConfig.isExtensionOwnedTerminal ||
            shellLaunchConfig.isFeatureTerminal ||
            shellLaunchConfig.hideFromUser ||
            shellLaunchConfig.attachPersistentProcess ||
            this._terminalConfigurationService.config.sendKeybindingsToShell ||
            !this._configurationService.getValue(TerminalInitialHintSettingId.Enabled)
        ) {
            return;
        }

        const waitForInput = (detection: ICommandDetectionCapability) => {
            this._register(
                Event.once(detection.promptInputModel.onDidStartInput)(() => this._showHint(xterm, detection))
            );
        };
        const detection = capabilities.get(TerminalCapability.CommandDetection);
        if (detection) {
            waitForInput(detection);
            return;
        }
        this._register(
            Event.once(capabilities.onDidAddCommandDetectionCapability)((added) => {
                if (added.promptInputModel.value) {
                    waitForInput(added);
                } else {
                    this._showHint(xterm, added);
                }
            })
        );
    }

    private _showHint(xterm: OpenTerminal, detection: ICommandDetectionCapability): void {
        const { promptInputModel, commands } = detection;
        if (
            promptInputModel.value ||
            commands.length ||
            !this._configurationService.getValue(TerminalInitialHintSettingId.Enabled)
        ) {
            return;
        }

        const { raw } = xterm;
        const position = this._register(new DisposableStore());
        let decoration: IDecoration | undefined;
        let column: number | undefined;
        let widget: TerminalInitialHintWidget | undefined;

        const render = (element: HTMLElement) => {
            const firstRender = !widget;
            if (!widget) {
                if (!xterm.isFocused) {
                    return;
                }
                widget = this._register(
                    this._instantiationService.createInstance(TerminalInitialHintWidget, () => this.dispose())
                );
                if (!widget.domNode) {
                    this.dispose();
                    return;
                }
            }
            if (widget.domNode && widget.domNode.parentElement !== element) {
                element.appendChild(widget.domNode);
                element.classList.add('terminal-initial-hint');
                const font = xterm.getFont();
                if (font) {
                    element.style.fontFamily = font.fontFamily;
                    element.style.fontSize = font.fontSize + 'px';
                }
                if (firstRender) {
                    widget.announce();
                }
            }
            element.style.width = ((raw.cols - raw.buffer.active.cursorX) / raw.cols) * 100 + '%';
        };

        const reposition = () => {
            const { cursorX, cursorY, baseY } = raw.buffer.active;
            if (decoration && column === cursorX && decoration.marker.line === baseY + cursorY) {
                return;
            }
            position.clear();
            decoration = undefined;
            if (!cursorX || promptInputModel.value || commands.length) {
                return;
            }
            const marker = raw.registerMarker();
            if (!marker) {
                return;
            }
            decoration = raw.registerDecoration({ marker, x: cursorX + 1 });
            if (!decoration) {
                marker.dispose();
                return;
            }
            column = cursorX;
            position.add(decoration.onRender(render));
            position.add(decoration);
            position.add(marker);
        };

        this._register(
            this._ctx.instance.onDidFocus(() => {
                if (widget?.domNode?.isConnected) {
                    widget.announce();
                } else if (decoration?.element) {
                    render(decoration.element);
                }
            })
        );
        this._register(raw.onKey(() => this.dispose()));
        this._register(
            this._configurationService.onDidChangeConfiguration((e) => {
                if (
                    e.affectsConfiguration(TerminalInitialHintSettingId.Enabled) &&
                    !this._configurationService.getValue(TerminalInitialHintSettingId.Enabled)
                ) {
                    this.dispose();
                }
            })
        );
        this._register(
            promptInputModel.onDidChangeInput(() => {
                if (promptInputModel.value) {
                    this.dispose();
                }
            })
        );
        this._register(raw.onCursorMove(reposition));
        reposition();
    }
}
registerTerminalContribution(TerminalInitialHintContribution.ID, TerminalInitialHintContribution, false);
