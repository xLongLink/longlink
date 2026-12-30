/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { timeout } from '../../../../../src/vs/base/common/async.js';
import { Emitter, Event } from '../../../../../src/vs/base/common/event.js';
import { IChannel, IServerChannel } from '../../../../../src/vs/base/parts/ipc/common/ipc.js';

export interface IMarcoPoloEvent {
    answer: string;
}

export interface ITestService {
    readonly onMarco: Event<IMarcoPoloEvent>;
    marco(): Promise<string>;
    pong(ping: string): Promise<{ incoming: string; outgoing: string }>;
    cancelMe(): Promise<boolean>;
}

export class TestService implements ITestService {
    private readonly _onMarco = new Emitter<IMarcoPoloEvent>();
    readonly onMarco: Event<IMarcoPoloEvent> = this._onMarco.event;

    marco(): Promise<string> {
        this._onMarco.fire({ answer: 'polo' });
        return Promise.resolve('polo');
    }

    pong(ping: string): Promise<{ incoming: string; outgoing: string }> {
        return Promise.resolve({ incoming: ping, outgoing: 'pong' });
    }

    cancelMe(): Promise<boolean> {
        return Promise.resolve(timeout(100)).then(() => true);
    }
}

export class TestChannel implements IServerChannel {
    constructor(private testService: ITestService) {}

    listen<T>(_: unknown, event: string): Event<T>;
    listen(_: unknown, event: string): Event<unknown> {
        switch (event) {
            case 'marco':
                return this.testService.onMarco;
        }

        throw new Error('Event not found');
    }

    call<T>(_: unknown, command: string, arg?: unknown): Promise<T>;
    call(_: unknown, command: string, arg?: unknown): Promise<unknown> {
        switch (command) {
            case 'pong':
                if (typeof arg !== 'string') throw new Error('Expected ping string');
                return this.testService.pong(arg);
            case 'cancelMe':
                return this.testService.cancelMe();
            case 'marco':
                return this.testService.marco();
            default:
                return Promise.reject(new Error(`command not found: ${command}`));
        }
    }
}

export class TestServiceClient implements ITestService {
    get onMarco(): Event<IMarcoPoloEvent> {
        return this.channel.listen('marco');
    }

    constructor(private channel: IChannel) {}

    marco(): Promise<string> {
        return this.channel.call('marco');
    }

    pong(ping: string): Promise<{ incoming: string; outgoing: string }> {
        return this.channel.call('pong', ping);
    }

    cancelMe(): Promise<boolean> {
        return this.channel.call('cancelMe');
    }
}
