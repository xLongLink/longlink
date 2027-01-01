/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { IChannel, IServerChannel } from '@vswork/core/parts/ipc/common/ipc.js';

import {
    IAttachSessionEvent,
    ICloseSessionEvent,
    IExtensionHostDebugService,
    IOpenExtensionWindowResult,
    IReloadSessionEvent,
    ITerminateSessionEvent
} from '@/vs/platform/debug/common/extensionHostDebug.js';

export class ExtensionHostDebugBroadcastChannel<TContext> extends Disposable implements IServerChannel<TContext> {
    static readonly ChannelName = 'extensionhostdebugservice';

    private readonly _onCloseEmitter = this._register(new Emitter<ICloseSessionEvent>());
    private readonly _onReloadEmitter = this._register(new Emitter<IReloadSessionEvent>());
    private readonly _onTerminateEmitter = this._register(new Emitter<ITerminateSessionEvent>());
    private readonly _onAttachEmitter = this._register(new Emitter<IAttachSessionEvent>());

    call<T>(ctx: TContext, command: string, arg?: unknown[]): Promise<T>;
    call(ctx: TContext, command: string, arg: unknown[] = []): Promise<unknown> {
        const [sessionId, port, subId] = arg;
        if (typeof sessionId !== 'string') throw new Error('Invalid debug session ID');
        switch (command) {
            case 'close':
                return Promise.resolve(this._onCloseEmitter.fire({ sessionId }));
            case 'reload':
                return Promise.resolve(this._onReloadEmitter.fire({ sessionId }));
            case 'terminate':
                return Promise.resolve(this._onTerminateEmitter.fire({ sessionId }));
            case 'attach':
                if (typeof port !== 'number' || (subId !== undefined && typeof subId !== 'string'))
                    throw new Error('Invalid debug attachment');
                return Promise.resolve(this._onAttachEmitter.fire({ sessionId, port, subId }));
        }
        throw new Error('Method not implemented.');
    }

    listen<T>(ctx: TContext, event: string): Event<T>;
    listen(ctx: TContext, event: string): Event<unknown> {
        switch (event) {
            case 'close':
                return this._onCloseEmitter.event;
            case 'reload':
                return this._onReloadEmitter.event;
            case 'terminate':
                return this._onTerminateEmitter.event;
            case 'attach':
                return this._onAttachEmitter.event;
        }
        throw new Error('Method not implemented.');
    }
}

export class ExtensionHostDebugChannelClient extends Disposable implements IExtensionHostDebugService {
    declare readonly _serviceBrand: undefined;

    constructor(private channel: IChannel) {
        super();
    }

    reload(sessionId: string): void {
        this.channel.call('reload', [sessionId])?.catch(onUnexpectedError);
    }

    get onReload(): Event<IReloadSessionEvent> {
        return this.channel.listen('reload');
    }

    close(sessionId: string): void {
        this.channel.call('close', [sessionId])?.catch(onUnexpectedError);
    }

    get onClose(): Event<ICloseSessionEvent> {
        return this.channel.listen('close');
    }

    attachSession(sessionId: string, port: number, subId?: string): void {
        this.channel.call('attach', [sessionId, port, subId])?.catch(onUnexpectedError);
    }

    get onAttachSession(): Event<IAttachSessionEvent> {
        return this.channel.listen('attach');
    }

    terminateSession(sessionId: string, subId?: string): void {
        this.channel.call('terminate', [sessionId, subId])?.catch(onUnexpectedError);
    }

    get onTerminateSession(): Event<ITerminateSessionEvent> {
        return this.channel.listen('terminate');
    }

    openExtensionDevelopmentHostWindow(args: string[], debugRenderer: boolean): Promise<IOpenExtensionWindowResult> {
        return this.channel.call('openExtensionDevelopmentHostWindow', [args, debugRenderer]);
    }

    attachToCurrentWindowRenderer(windowId: number): Promise<IOpenExtensionWindowResult> {
        return this.channel.call('attachToCurrentWindowRenderer', [windowId]);
    }
}
