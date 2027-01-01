/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '@vswork/core/browser/dom.js';
import { Delayer } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import { Disposable, DisposableStore, MutableDisposable } from '@vswork/core/common/lifecycle.js';
import { OperatingSystem } from '@vswork/core/common/platform.js';
import { MicrotaskDelay } from '@vswork/core/common/symbols.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ITerminalCapabilityStore } from '@vswork/platform/terminal/common/capabilities/capabilities.js';
import { TerminalCapabilityStore } from '@vswork/platform/terminal/common/capabilities/terminalCapabilityStore.js';
import { IMergedEnvironmentVariableCollection } from '@vswork/platform/terminal/common/environmentVariable.js';
import { ITerminalBackend } from '@vswork/platform/terminal/common/terminal.js';

import { IEnvironmentVariableInfo } from '@/vs/workbench/contrib/terminal/common/environmentVariable.js';
import { ITerminalProcessInfo, ProcessState } from '@/vs/workbench/contrib/terminal/common/terminal.js';
import {
    IDetachedTerminalInstance,
    IDetachedXTermOptions,
    IDetachedXtermTerminal,
    ITerminalContribution,
    IXtermAttachToElementOptions
} from '@/vs/workbench/contrib/terminal/browser/terminal.js';
import { TerminalExtensionsRegistry } from '@/vs/workbench/contrib/terminal/browser/terminalExtensions.js';
import { TerminalWidgetManager } from '@/vs/workbench/contrib/terminal/browser/widgets/widgetManager.js';
import { XtermTerminal } from '@/vs/workbench/contrib/terminal/browser/xterm/xtermTerminal.js';

export class DetachedTerminal extends Disposable implements IDetachedTerminalInstance {
    private readonly _widgets = this._register(new TerminalWidgetManager());
    public readonly capabilities: ITerminalCapabilityStore;
    private readonly _contributions: Map<string, ITerminalContribution> = new Map();
    private readonly _attachDisposables = this._register(new MutableDisposable<DisposableStore>());

    public domElement?: HTMLElement;

    public get xterm(): IDetachedXtermTerminal {
        return this._xterm;
    }
    public readonly onData: Event<string>;

    constructor(
        private readonly _xterm: XtermTerminal,
        options: IDetachedXTermOptions,
        @IInstantiationService instantiationService: IInstantiationService
    ) {
        super();
        this.onData = this._xterm.raw.onData;
        const capabilities = options.capabilities ?? new TerminalCapabilityStore();
        this._register(capabilities);
        this.capabilities = capabilities;
        this._register(_xterm);

        // Initialize contributions
        const contributionDescs = TerminalExtensionsRegistry.getTerminalContributions();
        for (const desc of contributionDescs) {
            if (this._contributions.has(desc.id)) {
                onUnexpectedError(new Error(`Cannot have two terminal contributions with the same id ${desc.id}`));
                continue;
            }
            if (desc.canRunInDetachedTerminals === false) {
                continue;
            }

            let contribution: ITerminalContribution;
            try {
                contribution = instantiationService.createInstance(desc.ctor, {
                    instance: this,
                    processManager: options.processInfo,
                    widgetManager: this._widgets
                });
                this._contributions.set(desc.id, contribution);
                this._register(contribution);
            } catch (err) {
                onUnexpectedError(err);
            }
        }

        // xterm is already by the time DetachedTerminal is created, so trigger everything
        // on the next microtask, allowing the caller to do any extra initialization
        this._register(new Delayer(MicrotaskDelay))
            .trigger(() => {
                for (const contr of this._contributions.values()) {
                    contr.xtermReady?.(this._xterm);
                }
            })
            ?.catch(onUnexpectedError);
    }

    get selection(): string | undefined {
        return this._xterm && this.hasSelection() ? this._xterm.raw.getSelection() : undefined;
    }

    hasSelection(): boolean {
        return this._xterm.hasSelection();
    }

    clearSelection(): void {
        this._xterm.clearSelection();
    }

    focus(force?: boolean): void {
        if (force || !dom.getActiveWindow().getSelection()?.toString()) {
            this.xterm.focus();
        }
    }

    attachToElement(container: HTMLElement, options?: Partial<IXtermAttachToElementOptions>): void {
        this.domElement = container;
        const screenElement = this._xterm.attachToElement(container, options);
        this._widgets.attachToElement(screenElement);

        const attachStore = new DisposableStore();
        const scheduleFocus = () => {
            // Defer so scrollable containers can handle focus first; ensures textarea focus sticks
            setTimeout(() => this.focus(true), 0);
        };
        attachStore.add(dom.addDisposableListener(container, dom.EventType.MOUSE_DOWN, scheduleFocus));
        this._attachDisposables.value = attachStore;
    }

    forceScrollbarVisibility(): void {
        this.domElement?.classList.add('force-scrollbar');
    }

    resetScrollbarVisibility(): void {
        this.domElement?.classList.remove('force-scrollbar');
    }

    getContribution<T extends ITerminalContribution>(id: string): T | null {
        return this._contributions.get(id) as T | null;
    }
}

/**
 * Implements {@link ITerminalProcessInfo} for a detached terminal where most
 * properties are stubbed. Properties are mutable and can be updated by
 * the instantiator.
 */
export class DetachedProcessInfo extends Disposable implements ITerminalProcessInfo {
    processState = ProcessState.Running;
    ptyProcessReady = Promise.resolve();
    shellProcessId: number | undefined;
    remoteAuthority: string | undefined;
    os: OperatingSystem | undefined;
    userHome: string | undefined;
    initialCwd = '';
    environmentVariableInfo: IEnvironmentVariableInfo | undefined;
    persistentProcessId: number | undefined;
    shouldPersist = false;
    hasWrittenData = false;
    hasChildProcesses = false;
    backend: ITerminalBackend | undefined;
    capabilities: ITerminalCapabilityStore;
    shellIntegrationNonce = '';
    extEnvironmentVariableCollection: IMergedEnvironmentVariableCollection | undefined;

    constructor(initialValues: Partial<ITerminalProcessInfo>) {
        super();
        Object.assign(this, initialValues);
        this.capabilities = this._register(new TerminalCapabilityStore());
    }
}
