/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';

import { IExtHostRpcService } from '../../../../../src/vs/workbench/api/common/extHostRpcService.js';
import { ExtensionHostKind } from '../../../../../src/vs/workbench/services/extensions/common/extensionHostKind.js';
import { IExtHostContext } from '../../../../../src/vs/workbench/services/extensions/common/extHostCustomers.js';
import {
    Proxied,
    ProxyIdentifier,
    SerializableObjectWithBuffers
} from '../../../../../src/vs/workbench/services/extensions/common/proxyIdentifier.js';
import {
    parseJsonAndRestoreBufferRefs,
    stringifyJsonWithBufferRefs
} from '../../../../../src/vs/workbench/services/extensions/common/rpcProtocol.js';

export function SingleProxyRPCProtocol(thing: unknown): IExtHostContext & IExtHostRpcService {
    function getProxy<T>(identifier: ProxyIdentifier<T>): Proxied<T>;
    function getProxy(): unknown {
        return thing;
    }
    return {
        _serviceBrand: undefined,
        remoteAuthority: null!,
        getProxy,
        set<T, R extends T>(identifier: ProxyIdentifier<T>, value: R): R {
            return value;
        },
        dispose: undefined!,
        assertRegistered: undefined!,
        drain: undefined!,
        extensionHostKind: ExtensionHostKind.LocalProcess
    };
}

/** Makes a fake {@link SingleProxyRPCProtocol} on which any method can be called */
export function AnyCallRPCProtocol<T extends object>(useCalls?: { [K in keyof T]: T[K] }) {
    return SingleProxyRPCProtocol(
        new Proxy(
            {},
            {
                get(_target, prop: string) {
                    if (useCalls && prop in useCalls) {
                        const member: unknown = Reflect.get(useCalls, prop);
                        return member;
                    }
                    return () => Promise.resolve(undefined);
                }
            }
        )
    );
}

export class TestRPCProtocol implements IExtHostContext, IExtHostRpcService {
    public _serviceBrand: undefined;
    public remoteAuthority = null!;
    public extensionHostKind = ExtensionHostKind.LocalProcess;

    private _callCountValue: number = 0;
    private _idle?: Promise<void>;
    private _completeIdle?: () => void;
    private readonly _locals = new Map<string, unknown>();
    private readonly _proxies = new Map<string, object>();

    drain(): Promise<void> {
        return Promise.resolve();
    }

    private get _callCount(): number {
        return this._callCountValue;
    }

    private set _callCount(value: number) {
        this._callCountValue = value;
        if (this._callCountValue === 0) {
            this._completeIdle?.();
            this._idle = undefined;
        }
    }

    async sync(): Promise<void> {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (this._callCount === 0) return;
        return (this._idle ??= new Promise<void>((resolve) => {
            this._completeIdle = resolve;
        }));
    }

    public getProxy<T>(identifier: ProxyIdentifier<T>): Proxied<T>;
    public getProxy(identifier: ProxyIdentifier<unknown>): unknown {
        let proxy = this._proxies.get(identifier.sid);
        if (!proxy) {
            proxy = this._createProxy(identifier.sid);
            this._proxies.set(identifier.sid, proxy);
        }
        return proxy;
    }

    private _createProxy(proxyId: string) {
        const handler = {
            get: (target: Record<PropertyKey, unknown>, name: PropertyKey) => {
                if (typeof name === 'string' && !target[name] && name[0] === '$') {
                    target[name] = (...myArgs: unknown[]) => {
                        return this._remoteCall(proxyId, name, myArgs);
                    };
                }

                return target[name];
            }
        };
        return new Proxy<Record<PropertyKey, unknown>>({ __proto__: null }, handler);
    }

    public set<T, R extends T>(identifier: ProxyIdentifier<T>, value: R): R {
        this._locals.set(identifier.sid, value);
        return value;
    }

    protected async _remoteCall(proxyId: string, path: string, args: unknown[]): Promise<unknown> {
        this._callCount++;
        try {
            await new Promise<void>((resolve) => setTimeout(resolve, 0));
            const instance = this._locals.get(proxyId);
            if (!instance || (typeof instance !== 'object' && typeof instance !== 'function'))
                throw new Error('Unknown actor ' + proxyId);
            const method: unknown = Reflect.get(instance, path);
            if (!isMethod(method)) throw new Error('Unknown method ' + path);
            const result = await method.apply(instance, args.map(simulateWireTransfer));
            return simulateWireTransfer(result);
        } finally {
            this._callCount--;
        }
    }

    public dispose() {}

    public assertRegistered(_identifiers: ProxyIdentifier<unknown>[]): void {
        throw new Error('Not implemented!');
    }
}

function isMethod(value: unknown): value is (...args: unknown[]) => unknown {
    return typeof value === 'function';
}
function simulateWireTransfer(obj: unknown): unknown {
    if (!obj) {
        return obj;
    }

    if (CancellationToken.isCancellationToken(obj)) {
        return obj;
    }

    if (Array.isArray(obj)) {
        return obj.map(simulateWireTransfer);
    }

    if (obj instanceof SerializableObjectWithBuffers) {
        const { jsonString, referencedBuffers } = stringifyJsonWithBufferRefs(obj);
        return parseJsonAndRestoreBufferRefs(jsonString, referencedBuffers, null);
    } else {
        return JSON.parse(JSON.stringify(obj));
    }
}
