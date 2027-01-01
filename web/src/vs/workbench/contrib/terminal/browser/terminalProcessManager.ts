/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '@/vs/base/common/event.js';
import { Disposable, DisposableStore } from '@/vs/base/common/lifecycle.js';
import { DeferredPromise } from '@/vs/base/common/async.js';
import type { ISerializedCommandDetectionCapability } from '@/vs/platform/terminal/common/capabilities/capabilities.js';
import { generateUuid } from '@/vs/base/common/uuid.js';
import { TerminalCapabilityStore } from '@/vs/platform/terminal/common/capabilities/terminalCapabilityStore.js';
import {
    IProcessDataEvent,
    IProcessProperty,
    IProcessPropertyMap,
    IProcessReadyEvent,
    IShellLaunchConfig,
    ITerminalPty,
    ProcessPropertyType
} from '@/vs/platform/terminal/common/terminal.js';
import {
    IBeforeProcessDataEvent,
    ITerminalProcessManager,
    ProcessState
} from '@/vs/workbench/contrib/terminal/common/terminal.js';

export class TerminalProcessManager extends Disposable implements ITerminalProcessManager {
    processState = ProcessState.Uninitialized;
    processTraits: IProcessReadyEvent | undefined;
    processReadyTimestamp = 0;
    hasChildProcesses = false;
    readonly backend = undefined;
    readonly remoteAuthority = undefined;
    readonly os = undefined;
    readonly userHome = undefined;
    readonly extEnvironmentVariableCollection = undefined;
    readonly capabilities = this._register(new TerminalCapabilityStore());
    readonly shellIntegrationNonce: string;
    private readonly listeners = this._register(new DisposableStore());
    private pty?: ITerminalPty;

    private readonly _onPtyDisconnect = this._register(new Emitter<void>());
    readonly onPtyDisconnect = this._onPtyDisconnect.event;
    private readonly _onPtyReconnect = this._register(new Emitter<void>());
    readonly onPtyReconnect = this._onPtyReconnect.event;

    private readonly _onProcessReady = this._register(new Emitter<IProcessReadyEvent>());
    readonly onProcessReady = this._onProcessReady.event;
    private readonly _onBeforeProcessData = this._register(new Emitter<IBeforeProcessDataEvent>());
    readonly onBeforeProcessData = this._onBeforeProcessData.event;
    private readonly _onProcessData = this._register(new Emitter<IProcessDataEvent>());
    readonly onProcessData = this._onProcessData.event;
    private readonly _onProcessReplayComplete = this._register(new Emitter<void>());
    readonly onProcessReplayComplete = this._onProcessReplayComplete.event;
    private readonly _onDidChangeProperty = this._register(new Emitter<IProcessProperty>());
    readonly onDidChangeProperty = this._onDidChangeProperty.event;
    private readonly _onProcessExit = this._register(new Emitter<number | undefined>());
    readonly onProcessExit = this._onProcessExit.event;
    private readonly _onRestoreCommands = this._register(new Emitter<ISerializedCommandDetectionCapability>());
    readonly onRestoreCommands = this._onRestoreCommands.event;

    private ready = new DeferredPromise<void>();
    get ptyProcessReady() {
        return this.ready.p;
    }

    constructor(
        private readonly instanceId: number,
        nonce: string | undefined,
    ) {
        super();
        this.shellIntegrationNonce = nonce ?? generateUuid();
    }

    get shellProcessId() {
        return this.processTraits?.pid;
    }
    get initialCwd() {
        return this.processTraits?.cwd ?? '';
    }
    get persistentProcessId() {
        return this.pty?.id;
    }
    get shouldPersist() {
        return this.pty?.shouldPersist ?? false;
    }

    override dispose(immediate = false): void {
        if (this.pty) {
            this.processState = ProcessState.KilledByUser;
            this.pty.shutdown(immediate);
            this.pty = undefined;
        }
        void this.ready.complete();
        super.dispose();
    }

    async detachFromProcess(forcePersist?: boolean) {
        await this.pty?.detach?.(forcePersist);
        this.listeners.clear();
        this.pty = undefined;
    }

    async relaunch(config: IShellLaunchConfig, cols: number, rows: number, reset: boolean) {
        this.listeners.clear();
        this.pty?.shutdown(true);
        this.pty = undefined;
        this.processTraits = undefined;
        this.hasChildProcesses = false;
        void this.ready.complete();
        this.ready = new DeferredPromise<void>();
        if (reset) this._onProcessData.fire({ data: '\x1bc', trackCommit: false });
        return this.createProcess(config, cols, rows);
    }

    async createProcess(config: IShellLaunchConfig, cols: number, rows: number) {
        if (this._store.isDisposed) return;
        if (!config.customPtyImplementation) return { message: 'Workspace terminal unavailable.' };
        const pty = config.customPtyImplementation(this.instanceId, cols, rows);
        this.pty = pty;
        this.processState = ProcessState.Launching;
        this.listeners.add(
            pty.onProcessReady((event) => {
                this.processTraits = event;
                this.processReadyTimestamp = Date.now();
                this.processState = ProcessState.Running;
                void this.ready.complete();
                this._onDidChangeProperty.fire({ type: ProcessPropertyType.InitialCwd, value: event.cwd });
                this._onProcessReady.fire(event);
            })
        );
        this.listeners.add(
            pty.onProcessData((value) => {
                const event = typeof value === 'string' ? { data: value, trackCommit: false } : value;
                this._onBeforeProcessData.fire(event);
                if (event.data) this._onProcessData.fire(event);
            })
        );
        this.listeners.add(
            pty.onProcessExit((code) => {
                this.listeners.clear();
                this.pty = undefined;
                void this.ready.complete();
                if (this.processState === ProcessState.Launching) this.processState = ProcessState.KilledDuringLaunch;
                else if (this.processState === ProcessState.Running) this.processState = ProcessState.KilledByProcess;
                this._onProcessExit.fire(code);
            })
        );
        if (pty.onConnectionChange)
            this.listeners.add(
                pty.onConnectionChange((connected) => {
                    if (connected) this._onPtyReconnect.fire();
                    else this._onPtyDisconnect.fire();
                })
            );
        if (pty.onDidChangeProperty)
            this.listeners.add(
                pty.onDidChangeProperty((event) => {
                    if (event.type === ProcessPropertyType.HasChildProcesses) this.hasChildProcesses = !!event.value;
                    this._onDidChangeProperty.fire(event);
                })
            );
        if (pty.onProcessReplayComplete)
            this.listeners.add(pty.onProcessReplayComplete(() => this._onProcessReplayComplete.fire()));
        if (pty.onRestoreCommands)
            this.listeners.add(pty.onRestoreCommands((event) => this._onRestoreCommands.fire(event)));
        pty.resize(cols, rows);
        const result = await pty.start();
        return this.pty === pty ? result : undefined;
    }

    async setDimensions(cols: number, rows: number, _sync?: boolean, width?: number, height?: number) {
        this.pty?.resize(cols, rows, width, height);
    }

    async write(data: string) {
        const ready = this.ptyProcessReady;
        await ready;
        if (ready !== this.ptyProcessReady) return;
        this.pty?.input(data);
    }

    async clearBuffer() {
        await this.pty?.clearBuffer?.();
    }
    async freePortKillProcess(port: string) {
        await this.pty?.freePortKillProcess?.(port);
    }
    async sendSignal(signal: string) {
        this.pty?.sendSignal?.(signal);
    }
    async processBinary(data: string) {
        await this.pty?.processBinary?.(data);
    }
    async setUnicodeVersion(version: '6' | '11') {
        await this.pty?.setUnicodeVersion?.(version);
    }
    acknowledgeDataEvent(count: number) {
        this.pty?.acknowledgeDataEvent?.(count);
    }

    async refreshProperty<T extends ProcessPropertyType>(type: T): Promise<IProcessPropertyMap[T]> {
        if (!this.pty?.refreshProperty) throw new Error('Cannot refresh property when process is not set');
        return this.pty.refreshProperty(type);
    }

    async updateProperty<T extends ProcessPropertyType>(type: T, value: IProcessPropertyMap[T]) {
        await this.pty?.updateProperty?.(type, value);
    }
}
