/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { TerminalInitialHintWidget } from '@/ui/features/terminalContrib/inlineHint/terminalInitialHintWidget.js';
import { Emitter, Event } from '@/vs/base/common/event.js';
import { Disposable, DisposableStore, MutableDisposable } from '@/vs/base/common/lifecycle.js';
import { hasKey } from '@/vs/base/common/types.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';
import {
    ITerminalCapabilityStore,
    TerminalCapability
} from '@/vs/platform/terminal/common/capabilities/capabilities.js';
import type { IDecoration, ITerminalAddon, Terminal as RawXtermTerminal } from '@xterm/xterm';

import {
    IDetachedTerminalInstance,
    ITerminalConfigurationService,
    ITerminalContribution,
    ITerminalInstance,
    IXtermTerminal
} from '@/vs/workbench/contrib/terminal/browser/terminal.js';
import {
    type IDetachedCompatibleTerminalContributionContext,
    type ITerminalContributionContext,
    registerTerminalContribution
} from '@/vs/workbench/contrib/terminal/browser/terminalExtensions.js';
import { TerminalInstance } from '@/vs/workbench/contrib/terminal/browser/terminalInstance.js';
import { TerminalInitialHintSettingId } from '@/vs/workbench/contrib/terminalContrib/inlineHint/common/terminalInitialHintConfiguration.js';

export class InitialHintAddon extends Disposable implements ITerminalAddon {
    private readonly _onDidRequestCreateHint = this._register(new Emitter<void>());
    get onDidRequestCreateHint(): Event<void> {
        return this._onDidRequestCreateHint.event;
    }
    private readonly _disposables = this._register(new MutableDisposable<DisposableStore>());

    constructor(private readonly _capabilities: ITerminalCapabilityStore) {
        super();
    }
    activate(_terminal: RawXtermTerminal): void {
        const store = this._register(new DisposableStore());
        this._disposables.value = store;
        const capability = this._capabilities.get(TerminalCapability.CommandDetection);
        if (capability) {
            store.add(
                Event.once(capability.promptInputModel.onDidStartInput)(() => this._onDidRequestCreateHint.fire())
            );
        } else {
            this._register(
                this._capabilities.onDidAddCapability((e) => {
                    if (e.id === TerminalCapability.CommandDetection) {
                        const capability = e.capability;
                        store.add(
                            Event.once(capability.promptInputModel.onDidStartInput)(() =>
                                this._onDidRequestCreateHint.fire()
                            )
                        );
                        if (!capability.promptInputModel.value) {
                            this._onDidRequestCreateHint.fire();
                        }
                    }
                })
            );
        }
    }
}

export class TerminalInitialHintContribution extends Disposable implements ITerminalContribution {
    static readonly ID = 'terminal.initialHint';

    private _addon: InitialHintAddon | undefined;

    private _hintWidget: HTMLElement | undefined;

    static get(instance: ITerminalInstance | IDetachedTerminalInstance): TerminalInitialHintContribution | null {
        return instance.getContribution<TerminalInitialHintContribution>(TerminalInitialHintContribution.ID);
    }
    private readonly _decoration = this._register(new MutableDisposable<IDecoration>());
    private _xterm: (IXtermTerminal & { raw: RawXtermTerminal }) | undefined;
    private readonly _cursorMoveListener = this._register(new MutableDisposable());

    constructor(
        private readonly _ctx: ITerminalContributionContext | IDetachedCompatibleTerminalContributionContext,
        @IConfigurationService
        private readonly _configurationService: IConfigurationService,
        @IInstantiationService
        private readonly _instantiationService: IInstantiationService,
        @ITerminalConfigurationService
        private readonly _terminalConfigurationService: ITerminalConfigurationService
    ) {
        super();
    }

    xtermOpen(xterm: IXtermTerminal & { raw: RawXtermTerminal }): void {
        // Don't show if the terminal was launched by an extension or a feature like debug
        if (
            hasKey(this._ctx.instance, { shellLaunchConfig: true }) &&
            (this._ctx.instance.shellLaunchConfig.isExtensionOwnedTerminal ||
                this._ctx.instance.shellLaunchConfig.isFeatureTerminal ||
                this._ctx.instance.shellLaunchConfig.hideFromUser)
        ) {
            return;
        }
        // Don't show if disabled
        if (!this._configurationService.getValue(TerminalInitialHintSettingId.Enabled)) {
            return;
        }
        // Don't show if keybindings are sent to shell, the hint's keybindings won't work
        if (this._terminalConfigurationService.config.sendKeybindingsToShell) {
            return;
        }
        this._xterm = xterm;
        this._addon = this._register(
            this._instantiationService.createInstance(InitialHintAddon, this._ctx.instance.capabilities)
        );
        this._xterm.raw.loadAddon(this._addon);
        this._register(this._addon.onDidRequestCreateHint(() => this._createHint()));
    }

    private _disposeHint(): void {
        this._hintWidget?.remove();
        this._hintWidget = undefined;
        this._decoration.clear();
    }

    private _createHint(): void {
        const instance = this._ctx.instance instanceof TerminalInstance ? this._ctx.instance : undefined;
        const commandDetectionCapability = instance?.capabilities.get(TerminalCapability.CommandDetection);
        if (
            !instance ||
            !this._xterm ||
            this._hintWidget ||
            !commandDetectionCapability ||
            commandDetectionCapability.promptInputModel.value ||
            !!instance.shellLaunchConfig.attachPersistentProcess ||
            commandDetectionCapability.commands.length > 0
        ) {
            return;
        }

        if (!this._configurationService.getValue(TerminalInitialHintSettingId.Enabled)) {
            return;
        }

        if (!this._decoration.value) {
            const marker = this._xterm.raw.registerMarker();
            if (!marker) {
                return;
            }

            if (this._xterm.raw.buffer.active.cursorX === 0) {
                return;
            }
            this._register(marker);
            this._decoration.value = this._xterm.raw.registerDecoration({
                marker,
                x: this._xterm.raw.buffer.active.cursorX + 1
            });
        }

        this._register(this._xterm.raw.onKey(() => this.dispose()));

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

        const inputModel = commandDetectionCapability.promptInputModel;
        if (inputModel) {
            this._register(
                inputModel.onDidChangeInput(() => {
                    if (inputModel.value) {
                        this.dispose();
                    }
                })
            );
        }

        // Listen to cursor move and recreate the hint (only if no input has been received)
        // Fixes #286080 an issue where the hint would not reposition correctly when the terminal's prompt changed
        this._cursorMoveListener.value = this._xterm.raw.onCursorMove(() => {
            if (!inputModel?.value) {
                this._disposeHint();
                this._createHint();
            }
        });

        if (!this._decoration.value) {
            return;
        }
        this._register(
            this._decoration.value.onRender((e) => {
                if (!this._hintWidget && this._xterm?.isFocused) {
                    const widget = this._register(
                        this._instantiationService.createInstance(TerminalInitialHintWidget, instance)
                    );
                    this._addon?.dispose();
                    this._hintWidget = widget.getDomNode();
                    if (!this._hintWidget) {
                        return;
                    }
                    e.appendChild(this._hintWidget);
                    e.classList.add('terminal-initial-hint');
                    const font = this._xterm.getFont();
                    if (font) {
                        e.style.fontFamily = font.fontFamily;
                        e.style.fontSize = font.fontSize + 'px';
                    }
                }
                if (this._hintWidget && this._xterm) {
                    const decoration = this._hintWidget.parentElement;
                    if (decoration) {
                        decoration.style.width =
                            ((this._xterm.raw.cols - this._xterm.raw.buffer.active.cursorX) / this._xterm.raw.cols) *
                                100 +
                            '%';
                    }
                }
            })
        );
    }
}
registerTerminalContribution(TerminalInitialHintContribution.ID, TerminalInitialHintContribution, false);
