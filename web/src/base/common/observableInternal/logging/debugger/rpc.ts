/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type ChannelFactory = (handler: IChannelHandler) => IChannel;

export interface IChannel {
    sendNotification(data: unknown): void;
    sendRequest(data: unknown): Promise<RpcRequestResult>;
}

export interface IChannelHandler {
    handleNotification(notificationData: unknown): void;
    handleRequest(requestData: unknown): Promise<RpcRequestResult> | RpcRequestResult;
}

export type RpcRequestResult = { type: 'result'; value: unknown } | { type: 'error'; value: unknown };

export type API = { host: Side; client: Side };

export type Side = {
    notifications: Record<string, (...args: never[]) => void>;
    requests: Record<string, (...args: never[]) => unknown>;
};

type MakeAsyncIfNot<TFn> = TFn extends (...args: infer TArgs) => infer TResult
    ? TResult extends Promise<unknown>
        ? TFn
        : (...args: TArgs) => Promise<TResult>
    : never;

export type MakeSideAsync<T extends Side> = {
    notifications: T['notifications'];
    requests: { [K in keyof T['requests']]: MakeAsyncIfNot<T['requests'][K]> };
};

export class SimpleTypedRpcConnection<T extends Side> {
    public static createHost<T extends API>(
        channelFactory: ChannelFactory,
        getHandler: () => T['host']
    ): SimpleTypedRpcConnection<MakeSideAsync<T['client']>> {
        return SimpleTypedRpcConnection.connect<T['client']>(channelFactory, getHandler);
    }

    public static createClient<T extends API>(
        channelFactory: ChannelFactory,
        getHandler: () => T['client']
    ): SimpleTypedRpcConnection<MakeSideAsync<T['host']>> {
        return SimpleTypedRpcConnection.connect<T['host']>(channelFactory, getHandler);
    }

    private constructor(public readonly api: T) {}

    private static connect<TRemote extends Side>(
        channelFactory: ChannelFactory,
        getHandler: () => Side
    ): SimpleTypedRpcConnection<MakeSideAsync<TRemote>>;
    private static connect(channelFactory: ChannelFactory, getHandler: () => Side): SimpleTypedRpcConnection<Side> {
        const channel = channelFactory({
            handleNotification: (notificationData) => {
                const [method, args] = parseMessage(notificationData);
                const fn = getHandler().notifications[method];
                if (!fn) {
                    throw new Error(`Unknown notification "${method}"!`);
                }
                Reflect.apply(fn, undefined, args);
            },
            handleRequest: (requestData) => {
                try {
                    const [method, args] = parseMessage(requestData);
                    const handlers = getHandler().requests;
                    const result: unknown = Reflect.apply(handlers[method], handlers, args);
                    return { type: 'result', value: result };
                } catch (e) {
                    return { type: 'error', value: e };
                }
            }
        });

        const requests = new Proxy(
            {},
            {
                get: (target, key: string) => {
                    // Answering `then` makes this proxy a thenable, so `await` would send a bogus request and never settle.
                    if (key === 'then') {
                        return undefined;
                    }
                    return async (...args: unknown[]) => {
                        const result = await channel.sendRequest([key, args] satisfies OutgoingMessage);
                        if (result.type === 'error') {
                            throw result.value;
                        } else {
                            return result.value;
                        }
                    };
                }
            }
        );

        const notifications = new Proxy(
            {},
            {
                get: (target, key: string) => {
                    // Answering `then` makes this proxy a thenable, so `await` would send a bogus notification and never settle.
                    if (key === 'then') {
                        return undefined;
                    }
                    return (...args: unknown[]) => {
                        channel.sendNotification([key, args] satisfies OutgoingMessage);
                    };
                }
            }
        );

        return new SimpleTypedRpcConnection({ notifications, requests });
    }
}

type OutgoingMessage = [method: string, args: unknown[]];

function parseMessage(data: unknown): OutgoingMessage {
    if (!Array.isArray(data) || typeof data[0] !== 'string' || !Array.isArray(data[1])) {
        throw new Error('Invalid RPC message');
    }
    return [data[0], data[1]];
}
