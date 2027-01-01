/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ErrorNoTelemetry } from '@/vs/base/common/errors.js';
import { Event } from '@/vs/base/common/event.js';
import type { DisposableStore } from '@/vs/base/common/lifecycle.js';
import { revive } from '@/vs/base/common/marshalling.js';
import * as strings from '@/vs/base/common/strings.js';
import { isUndefinedOrNull } from '@/vs/base/common/types.js';
import type { IChannel, IServerChannel } from '@/vs/base/parts/ipc/common/ipc.js';

function isEvent(value: unknown): value is Event<unknown> {
    return typeof value === 'function';
}

export interface IProxyOptions {
    /**
     * Disables automatic marshalling of `URI`.
     * If marshalling is disabled, `UriComponents`
     * must be used instead.
     */
    disableMarshalling?: boolean;
}

export interface ICreateServiceChannelOptions extends IProxyOptions {
    /**
     * Events that should subscribe lazily and not replay emissions before the first IPC listener.
     */
    unbufferedEvents?: readonly string[];
}

export function fromService<TContext>(
    service: unknown,
    disposables: DisposableStore,
    options?: ICreateServiceChannelOptions
): IServerChannel<TContext> {
    if (!service || (typeof service !== 'object' && typeof service !== 'function'))
        throw new ErrorNoTelemetry('Invalid IPC service');
    const handler = service;
    const disableMarshalling = options?.disableMarshalling;
    const unbufferedEvents = options?.unbufferedEvents ? new Set(options.unbufferedEvents) : undefined;

    // Buffer any event that should be supported by
    // iterating over all property keys and finding them
    // However, this will not work for services that
    // are lazy and use a Proxy within. For that we
    // still need to check later (see below).
    const mapEventNameToEvent = new Map<string, Event<unknown>>();
    for (const key in handler) {
        if (propertyIsEvent(key) && !unbufferedEvents?.has(key)) {
            const source: unknown = Reflect.get(handler, key);
            if (!isEvent(source)) continue;
            mapEventNameToEvent.set(key, Event.buffer(source, key, true, undefined, disposables));
        }
    }

    return new (class implements IServerChannel {
        listen<T>(_: unknown, event: string, arg: unknown): Event<T>;
        listen(_: unknown, event: string, arg: unknown): Event<unknown> {
            const eventImpl = mapEventNameToEvent.get(event);
            if (eventImpl) {
                return eventImpl;
            }

            const target: unknown = Reflect.get(handler, event);
            if (isEvent(target)) {
                if (propertyIsDynamicEvent(event)) {
                    const dynamic: unknown = Reflect.apply(target, handler, [arg]);
                    if (!isEvent(dynamic)) throw new ErrorNoTelemetry(`Invalid dynamic event: ${event}`);
                    return dynamic;
                }

                if (propertyIsEvent(event)) {
                    if (unbufferedEvents?.has(event)) {
                        return target;
                    }

                    mapEventNameToEvent.set(event, Event.buffer(target, event, true, undefined, disposables));

                    return mapEventNameToEvent.get(event)!;
                }
            }

            throw new ErrorNoTelemetry(`Event not found: ${event}`);
        }

        call<T>(_: unknown, command: string, args?: unknown[]): Promise<T>;
        call(_: unknown, command: string, args?: unknown[]): Promise<unknown> {
            const target: unknown = Reflect.get(handler, command);
            if (typeof target === 'function') {
                // Revive unless marshalling disabled
                if (!disableMarshalling && Array.isArray(args)) {
                    for (let i = 0; i < args.length; i++) {
                        args[i] = revive(args[i]);
                    }
                }

                const result: unknown = Reflect.apply(target, handler, args ?? []);
                return Promise.resolve(result);
            }

            throw new ErrorNoTelemetry(`Method not found: ${command}`);
        }
    })();
}

export interface ICreateProxyServiceOptions extends IProxyOptions {
    /**
     * If provided, will add the value of `context`
     * to each method call to the target.
     */
    context?: unknown;

    /**
     * If provided, will not proxy any of the properties
     * that are part of the Map but rather return that value.
     */
    properties?: Map<string, unknown>;
}

export function toService<T extends object>(channel: IChannel, options?: ICreateProxyServiceOptions): T {
    const disableMarshalling = options?.disableMarshalling;

    return new Proxy(
        {},
        {
            get(_target: T, propKey: PropertyKey) {
                if (typeof propKey === 'string') {
                    // Check for predefined values
                    if (options?.properties?.has(propKey)) {
                        return options.properties.get(propKey);
                    }

                    // Answering `then` makes this proxy a thenable, so `await` would forward it and never settle.
                    if (propKey === 'then') {
                        return undefined;
                    }

                    // Dynamic Event
                    if (propertyIsDynamicEvent(propKey)) {
                        return function (arg: unknown) {
                            return channel.listen(propKey, arg);
                        };
                    }

                    // Event
                    if (propertyIsEvent(propKey)) {
                        return channel.listen(propKey);
                    }

                    // Function
                    return async function (...args: unknown[]) {
                        // Add context if any
                        let methodArgs: unknown[];
                        if (options && !isUndefinedOrNull(options.context)) {
                            methodArgs = [options.context, ...args];
                        } else {
                            methodArgs = args;
                        }

                        const result = await channel.call(propKey, methodArgs);

                        // Revive unless marshalling disabled
                        if (!disableMarshalling) {
                            return revive(result);
                        }

                        return result;
                    };
                }

                throw new ErrorNoTelemetry(`Property not found: ${String(propKey)}`);
            }
        }
    ) as T;
}

function propertyIsEvent(name: string): boolean {
    // Assume a property is an event if it has a form of "onSomething"
    return name[0] === 'o' && name[1] === 'n' && strings.isUpperAsciiLetter(name.charCodeAt(2));
}

function propertyIsDynamicEvent(name: string): boolean {
    // Assume a property is a dynamic event (a method that returns an event) if it has a form of "onDynamicSomething"
    return /^onDynamic/.test(name) && strings.isUpperAsciiLetter(name.charCodeAt(9));
}
