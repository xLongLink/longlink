/* SPDX-License-Identifier: MIT */

import { VSBuffer } from '@vswork/core/common/buffer.js';
import { Emitter } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { isFunction } from '@vswork/core/common/types.js';
import { IMessagePassingProtocol } from '@vswork/core/parts/ipc/common/ipc.js';

export interface ManagementEvents {
    ipc(sequence: number, data: Uint8Array, acknowledge: () => void): void;
}

interface ManagementSocket {
    readonly connected: boolean;
    emit(event: 'ipc', ...args: Parameters<ManagementEvents['ipc']>): unknown;
    on(event: 'ipc', listener: ManagementEvents['ipc']): unknown;
    off(event: 'ipc', listener: ManagementEvents['ipc']): unknown;
    disconnect(): unknown;
}

// A Socket.IO disconnect can lose the acknowledgement for an already executed
// operation. Keep only unacknowledged messages and suppress duplicates on resume.
export class ManagementProtocol extends Disposable implements IMessagePassingProtocol {
    private readonly messages = this._register(new Emitter<VSBuffer>());
    readonly onMessage = this.messages.event;
    private readonly pending = new Map<number, VSBuffer>();
    private socket?: ManagementSocket;
    private sent = 0;
    private received = 0;

    private readonly receive = (sequence: unknown, data: unknown, acknowledge: unknown) => {
        if (
            typeof sequence !== 'number' ||
            !Number.isSafeInteger(sequence) ||
            sequence < 1 ||
            sequence > this.received + 1 ||
            !isFunction(acknowledge) ||
            !(data instanceof Uint8Array || data instanceof ArrayBuffer)
        ) {
            this.socket?.disconnect();
            return;
        }
        if (sequence > this.received) {
            this.received = sequence;
            this.messages.fire(VSBuffer.wrap(data instanceof ArrayBuffer ? new Uint8Array(data) : data));
        }
        acknowledge();
    };

    attach(socket: ManagementSocket): void {
        this.socket?.off('ipc', this.receive);
        this.socket = socket;
        socket.on('ipc', this.receive);
        for (const [sequence, message] of this.pending) {
            this.write(sequence, message);
        }
    }

    send(message: VSBuffer): void {
        this.pending.set(++this.sent, message);
        if (this.socket?.connected) {
            this.write(this.sent, message);
        }
    }

    private write(sequence: number, message: VSBuffer): void {
        this.socket?.emit('ipc', sequence, message.buffer, () => this.pending.delete(sequence));
    }

    override dispose(): void {
        this.socket?.off('ipc', this.receive);
        this.socket = undefined;
        this.pending.clear();
        super.dispose();
    }
}
