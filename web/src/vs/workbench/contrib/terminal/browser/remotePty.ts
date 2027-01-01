/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Barrier } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { hasKey } from '@vswork/core/common/types.js';
import {
    IProcessPropertyMap,
    ITerminalChildProcess,
    ITerminalLaunchError,
    ITerminalLaunchResult,
    ITerminalLogService,
    ProcessPropertyType
} from '@vswork/platform/terminal/common/terminal.js';

import { IRemoteAgentService } from '@/vs/workbench/services/remote/common/remoteAgentService.js';
import { BasePty } from '@/vs/workbench/contrib/terminal/common/basePty.js';
import { RemoteTerminalChannelClient } from '@/vs/workbench/contrib/terminal/common/remote/remoteTerminalChannel.js';

export class RemotePty extends BasePty implements ITerminalChildProcess {
    private readonly _startBarrier: Barrier;
    private _startRequested = false;

    constructor(
        id: number,
        shouldPersist: boolean,
        private readonly _remoteTerminalChannel: RemoteTerminalChannelClient,
        @IRemoteAgentService
        private readonly _remoteAgentService: IRemoteAgentService,
        @ITerminalLogService private readonly _logService: ITerminalLogService
    ) {
        super(id, shouldPersist);
        this._startBarrier = new Barrier();
    }

    async start(): Promise<ITerminalLaunchError | ITerminalLaunchResult | undefined> {
        this._startRequested = true;
        // Fetch the environment to check shell permissions
        const env = await this._remoteAgentService.getEnvironment();
        if (!env) {
            // Extension host processes are only allowed in remote extension hosts currently
            throw new Error('Could not fetch remote environment');
        }

        this._logService.trace('Spawning remote agent process', { terminalId: this.id });

        const startResult = await this._remoteTerminalChannel.start(this.id);

        if (startResult && hasKey(startResult, { message: true })) {
            // An error occurred
            return startResult;
        }

        this._startBarrier.open();
        return startResult;
    }

    async detach(forcePersist?: boolean): Promise<void> {
        if (this._startRequested) {
            await this._startBarrier.wait();
        }
        return this._remoteTerminalChannel.detachFromProcess(this.id, forcePersist);
    }

    cancelBeforeStart(): Promise<void> {
        return this._remoteTerminalChannel.shutdown(this.id, true);
    }

    shutdown(immediate: boolean): void {
        this._startBarrier
            .wait()
            .then((_) => {
                this._remoteTerminalChannel.shutdown(this.id, immediate)?.catch(onUnexpectedError);
            })
            .catch(onUnexpectedError);
    }

    input(data: string): void {
        if (this._inReplay) {
            return;
        }

        this._startBarrier
            .wait()
            .then((_) => {
                this._remoteTerminalChannel.input(this.id, data)?.catch(onUnexpectedError);
            })
            .catch(onUnexpectedError);
    }

    sendSignal(signal: string): void {
        if (this._inReplay) {
            return;
        }

        this._startBarrier
            .wait()
            .then((_) => {
                this._remoteTerminalChannel.sendSignal(this.id, signal)?.catch(onUnexpectedError);
            })
            .catch(onUnexpectedError);
    }

    processBinary(e: string): Promise<void> {
        return this._remoteTerminalChannel.processBinary(this.id, e);
    }

    resize(cols: number, rows: number, pixelWidth?: number, pixelHeight?: number): void {
        if (this._inReplay || (this._lastDimensions.cols === cols && this._lastDimensions.rows === rows)) {
            return;
        }
        this._lastDimensions.cols = cols;
        this._lastDimensions.rows = rows;
        this._startBarrier
            .wait()
            .then((_) => {
                this._remoteTerminalChannel
                    .resize(this.id, cols, rows, pixelWidth, pixelHeight)
                    ?.catch(onUnexpectedError);
            })
            .catch(onUnexpectedError);
    }

    async clearBuffer(): Promise<void> {
        await this._remoteTerminalChannel.clearBuffer(this.id);
    }

    freePortKillProcess(port: string): Promise<{ port: string; processId: string }> {
        if (!this._remoteTerminalChannel.freePortKillProcess) {
            throw new Error('freePortKillProcess does not exist on the local pty service');
        }
        return this._remoteTerminalChannel.freePortKillProcess(port);
    }

    acknowledgeDataEvent(charCount: number): void {
        // Support flow control for server spawned processes
        if (this._inReplay) {
            return;
        }

        this._startBarrier
            .wait()
            .then((_) => {
                this._remoteTerminalChannel.acknowledgeDataEvent(this.id, charCount)?.catch(onUnexpectedError);
            })
            .catch(onUnexpectedError);
    }

    async setUnicodeVersion(version: '6' | '11'): Promise<void> {
        return this._remoteTerminalChannel.setUnicodeVersion(this.id, version);
    }

    async refreshProperty<T extends ProcessPropertyType>(type: T): Promise<IProcessPropertyMap[T]> {
        return this._remoteTerminalChannel.refreshProperty(this.id, type);
    }

    async updateProperty<T extends ProcessPropertyType>(type: T, value: IProcessPropertyMap[T]): Promise<void> {
        return this._remoteTerminalChannel.updateProperty(this.id, type, value);
    }

    handleOrphanQuestion() {
        this._remoteTerminalChannel.orphanQuestionReply(this.id)?.catch(onUnexpectedError);
    }
}
