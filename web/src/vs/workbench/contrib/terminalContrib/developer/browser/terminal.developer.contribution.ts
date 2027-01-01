/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Delayer } from '@vswork/core/common/async.js';
import { VSBuffer } from '@vswork/core/common/buffer.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import {
    combinedDisposable,
    Disposable,
    DisposableMap,
    DisposableStore,
    dispose,
    IDisposable,
    MutableDisposable
} from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { Categories } from '@vswork/platform/action/common/actionCommonCategories.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { ITerminalCommand, TerminalCapability } from '@vswork/platform/terminal/common/capabilities/capabilities.js';
import { ITerminalLogService, TerminalSettingId } from '@vswork/platform/terminal/common/terminal.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';
import type { Terminal } from '@xterm/xterm';

import {
    type IStatusbarEntry,
    IStatusbarService,
    StatusbarAlignment
} from '@/vs/workbench/services/statusbar/browser/statusbar.js';
import {
    IInternalXtermTerminal,
    ITerminalContribution,
    ITerminalInstance,
    IXtermTerminal
} from '@/vs/workbench/contrib/terminal/browser/terminal.js';
import { registerTerminalAction } from '@/vs/workbench/contrib/terminal/browser/terminalActions.js';
import {
    type ITerminalContributionContext,
    registerTerminalContribution
} from '@/vs/workbench/contrib/terminal/browser/terminalExtensions.js';
import { TerminalContextKeys } from '@/vs/workbench/contrib/terminal/common/terminalContextKey.js';
import { TerminalDeveloperCommandId } from '@/vs/workbench/contrib/terminalContrib/developer/common/terminal.developer.js';
import '@/vs/workbench/contrib/terminalContrib/developer/browser/media/developer.css';

registerTerminalAction({
    id: TerminalDeveloperCommandId.ShowTextureAtlas,
    title: localize2('workbench.action.terminal.showTextureAtlas', 'Show Terminal Texture Atlas'),
    category: Categories.Developer,
    precondition: ContextKeyExpr.or(TerminalContextKeys.isOpen),
    run: async (c, accessor) => {
        const fileService = accessor.get(IFileService);
        const openerService = accessor.get(IOpenerService);
        const workspaceContextService = accessor.get(IWorkspaceContextService);
        const bitmap = await c.service.activeInstance?.xterm?.textureAtlas;
        if (!bitmap) {
            return;
        }
        const cwdUri = workspaceContextService.getWorkspace().folders[0].uri;
        const fileUri = URI.joinPath(cwdUri, 'textureAtlas.png');
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('bitmaprenderer');
        if (!ctx) {
            return;
        }
        ctx.transferFromImageBitmap(bitmap);
        const blob = await new Promise<Blob | null>((res) => {
            canvas.toBlob(res);
        });
        if (!blob) {
            return;
        }
        await fileService.writeFile(fileUri, VSBuffer.wrap(new Uint8Array(await blob.arrayBuffer())));
        openerService.open(fileUri)?.catch(onUnexpectedError);
    }
});

registerTerminalAction({
    id: TerminalDeveloperCommandId.WriteDataToTerminal,
    title: localize2('workbench.action.terminal.writeDataToTerminal', 'Write Data to Terminal'),
    category: Categories.Developer,
    run: async (c, accessor) => {
        const quickInputService = accessor.get(IQuickInputService);
        const instance = await c.service.getActiveOrCreateInstance();
        await c.service.revealActiveTerminal();
        await instance.processReady;
        if (!instance.xterm) {
            throw new Error(`Cannot write data to terminal if xterm isn't initialized`);
        }
        const data = await quickInputService.input({
            value: '',
            placeHolder: 'Enter data (supports \\n, \\r, \\xAB)',
            prompt: localize(
                'workbench.action.terminal.writeDataToTerminal.prompt',
                'Enter data to write directly to the terminal, bypassing the pty'
            )
        });
        if (!data) {
            return;
        }
        let escapedData = data.replace(/\\n/g, '\n').replace(/\\r/g, '\r');
        while (true) {
            const match = escapedData.match(/\\x([0-9a-fA-F]{2})/);
            if (match === null || match.index === undefined || match.length < 2) {
                break;
            }
            escapedData =
                escapedData.slice(0, match.index) +
                String.fromCharCode(parseInt(match[1], 16)) +
                escapedData.slice(match.index + 4);
        }
        const xterm = instance.xterm as IInternalXtermTerminal;
        xterm._writeText(escapedData);
    }
});

registerTerminalAction({
    id: TerminalDeveloperCommandId.RecordSession,
    title: localize2('workbench.action.terminal.recordSession', 'Record Terminal Session'),
    category: Categories.Developer,
    run: async (c, accessor) => {
        const clipboardService = accessor.get(IClipboardService);
        const commandService = accessor.get(ICommandService);
        const statusbarService = accessor.get(IStatusbarService);
        const store = new DisposableStore();

        // Set up status bar entry
        const text = localize('workbench.action.terminal.recordSession.recording', 'Recording terminal session...');
        const statusbarEntry: IStatusbarEntry = { text, name: text, ariaLabel: text, showProgress: true };
        const statusbarHandle = statusbarService.addEntry(statusbarEntry, 'recordSession', StatusbarAlignment.LEFT);
        store.add(statusbarHandle);

        // Create, reveal and focus instance
        const instance = await c.service.createTerminal();
        c.service.setActiveInstance(instance);
        await c.service.revealActiveTerminal();
        await Promise.all([instance.processReady, instance.focusWhenReady(true)]);

        // Record session
        return new Promise<void>((resolve) => {
            const events: unknown[] = [];
            const endRecording = () => {
                const session = JSON.stringify(events, null, 2);
                clipboardService.writeText(session)?.catch(onUnexpectedError);
                store.dispose();
                resolve();
            };

            const timer = store.add(new Delayer(5000));
            store.add(
                Event.runAndSubscribe(instance.onDimensionsChanged, () => {
                    events.push({ type: 'resize', cols: instance.cols, rows: instance.rows });
                    timer.trigger(endRecording)?.catch(onUnexpectedError);
                })
            );
            store.add(
                commandService.onWillExecuteCommand((e) => {
                    events.push({ type: 'command', id: e.commandId });
                    timer.trigger(endRecording)?.catch(onUnexpectedError);
                })
            );
            store.add(
                instance.onWillData((data) => {
                    events.push({ type: 'output', data });
                    timer.trigger(endRecording)?.catch(onUnexpectedError);
                })
            );
            store.add(
                instance.onDidSendText((data) => {
                    events.push({ type: 'sendText', data });
                    timer.trigger(endRecording)?.catch(onUnexpectedError);
                })
            );
            store.add(
                instance.xterm!.raw.onData((data) => {
                    events.push({ type: 'input', data });
                    timer.trigger(endRecording)?.catch(onUnexpectedError);
                })
            );
            let commandDetectedRegistered = false;
            store.add(
                Event.runAndSubscribe(instance.capabilities.onDidAddCapability, (_e) => {
                    if (commandDetectedRegistered) {
                        return;
                    }
                    const commandDetection = instance.capabilities.get(TerminalCapability.CommandDetection);
                    if (!commandDetection) {
                        return;
                    }
                    store.add(
                        commandDetection.promptInputModel.onDidChangeInput((_e) => {
                            events.push({
                                type: 'promptInputChange',
                                data: commandDetection.promptInputModel.getCombinedString()
                            });
                            timer.trigger(endRecording)?.catch(onUnexpectedError);
                        })
                    );
                    commandDetectedRegistered = true;
                })
            );
        });
    }
});

registerTerminalAction({
    id: TerminalDeveloperCommandId.RestartPtyHost,
    title: localize2('workbench.action.terminal.restartPtyHost', 'Restart Pty Host'),
    category: Categories.Developer,
    run: (c, accessor) => {
        const logService = accessor.get(ITerminalLogService);
        const backends = Array.from(c.instanceService.getRegisteredBackends());
        const unresponsiveBackends = backends.filter((e) => !e.isResponsive);
        // Restart only unresponsive backends if there are any
        const restartCandidates = unresponsiveBackends.length > 0 ? unresponsiveBackends : backends;
        for (const backend of restartCandidates) {
            logService.warn(`Restarting pty host for authority "${backend.remoteAuthority}"`);
            backend.restartPtyHost();
        }
    }
});

const enum DevModeContributionState {
    Off,
    WaitingForCapability,
    On
}

class DevModeContribution extends Disposable implements ITerminalContribution {
    static readonly ID = 'terminal.devMode';
    static get(instance: ITerminalInstance): DevModeContribution | null {
        return instance.getContribution<DevModeContribution>(DevModeContribution.ID);
    }

    private _xterm: (IXtermTerminal & { raw: Terminal }) | undefined;
    private readonly _activeDevModeDisposables = this._register(new MutableDisposable());
    private _currentColor = 0;

    private _state: DevModeContributionState = DevModeContributionState.Off;

    constructor(
        private readonly _ctx: ITerminalContributionContext,
        @IConfigurationService
        private readonly _configurationService: IConfigurationService
    ) {
        super();
        this._register(
            this._configurationService.onDidChangeConfiguration((e) => {
                if (e.affectsConfiguration(TerminalSettingId.DevMode)) {
                    this._updateDevMode();
                }
            })
        );
    }

    xtermReady(xterm: IXtermTerminal & { raw: Terminal }): void {
        this._xterm = xterm;
        this._updateDevMode();
    }

    private _updateDevMode() {
        const devMode: boolean = this._isEnabled();
        this._xterm?.raw.element?.classList.toggle('dev-mode', devMode);

        const commandDetection = this._ctx.instance.capabilities.get(TerminalCapability.CommandDetection);
        if (devMode) {
            if (commandDetection) {
                if (this._state === DevModeContributionState.On) {
                    return;
                }
                this._state = DevModeContributionState.On;
                const commandDecorations = new DisposableMap<ITerminalCommand, IDisposable>();
                const otherDisposables = new DisposableStore();
                this._activeDevModeDisposables.value = combinedDisposable(
                    commandDecorations,
                    otherDisposables,
                    // Prompt input
                    this._ctx.instance.onDidBlur(() => this._updateDevMode()),
                    this._ctx.instance.onDidFocus(() => this._updateDevMode()),
                    commandDetection.promptInputModel.onDidChangeInput(() => this._updateDevMode()),
                    // Sequence markers
                    commandDetection.onCommandFinished((command) => {
                        const colorClass = `color-${this._currentColor}`;
                        const decorations: IDisposable[] = [];
                        commandDecorations.set(command, combinedDisposable(...decorations));
                        if (command.promptStartMarker) {
                            const d = this._ctx.instance.xterm!.raw?.registerDecoration({
                                marker: command.promptStartMarker
                            });
                            if (d) {
                                decorations.push(d);
                                otherDisposables.add(
                                    d.onRender((e) => {
                                        e.textContent = 'A';
                                        e.classList.add('xterm-sequence-decoration', 'top', 'left', colorClass);
                                    })
                                );
                            }
                        }
                        if (command.marker) {
                            const d = this._ctx.instance.xterm!.raw?.registerDecoration({
                                marker: command.marker,
                                x: command.startX
                            });
                            if (d) {
                                decorations.push(d);
                                otherDisposables.add(
                                    d.onRender((e) => {
                                        e.textContent = 'B';
                                        e.classList.add('xterm-sequence-decoration', 'top', 'right', colorClass);
                                    })
                                );
                            }
                        }
                        if (command.executedMarker) {
                            const d = this._ctx.instance.xterm!.raw?.registerDecoration({
                                marker: command.executedMarker,
                                x: command.executedX
                            });
                            if (d) {
                                decorations.push(d);
                                otherDisposables.add(
                                    d.onRender((e) => {
                                        e.textContent = 'C';
                                        e.classList.add('xterm-sequence-decoration', 'bottom', 'left', colorClass);
                                    })
                                );
                            }
                        }
                        if (command.endMarker) {
                            const d = this._ctx.instance.xterm!.raw?.registerDecoration({ marker: command.endMarker });
                            if (d) {
                                decorations.push(d);
                                otherDisposables.add(
                                    d.onRender((e) => {
                                        e.textContent = 'D';
                                        e.classList.add('xterm-sequence-decoration', 'bottom', 'right', colorClass);
                                    })
                                );
                            }
                        }
                        this._currentColor = (this._currentColor + 1) % 2;
                    }),
                    commandDetection.onCommandInvalidated((commands) => {
                        for (const c of commands) {
                            const decorations = commandDecorations.get(c);
                            if (decorations) {
                                dispose(decorations);
                            }
                            commandDecorations.deleteAndDispose(c);
                        }
                    })
                );
            } else {
                if (this._state === DevModeContributionState.WaitingForCapability) {
                    return;
                }
                this._state = DevModeContributionState.WaitingForCapability;
                this._activeDevModeDisposables.value =
                    this._ctx.instance.capabilities.onDidAddCommandDetectionCapability((_e) => {
                        this._updateDevMode();
                    });
            }
        } else {
            if (this._state === DevModeContributionState.Off) {
                return;
            }
            this._state = DevModeContributionState.Off;
            this._activeDevModeDisposables.clear();
        }
    }

    private _isEnabled(): boolean {
        return this._configurationService.getValue(TerminalSettingId.DevMode) || false;
    }
}

registerTerminalContribution(DevModeContribution.ID, DevModeContribution);
