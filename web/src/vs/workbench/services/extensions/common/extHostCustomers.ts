/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDisposable } from '@vswork/core/common/lifecycle.js';
import { IObservable } from '@vswork/core/common/observable.js';
import { OperatingSystem } from '@vswork/core/common/platform.js';
import { BrandedService, IConstructorSignature } from '@vswork/platform/instantiation/common/instantiation.js';

import { ExtensionHostKind } from '@/vs/workbench/services/extensions/common/extensionHostKind.js';
import { IExtensionHostProxy } from '@/vs/workbench/services/extensions/common/extensionHostProxy.js';
import { IInternalExtensionService } from '@/vs/workbench/services/extensions/common/extensions.js';
import { IRPCProtocol, ProxyIdentifier } from '@/vs/workbench/services/extensions/common/proxyIdentifier.js';

export interface IExtHostContext extends IRPCProtocol {
    readonly remoteAuthority: string | null;
    readonly remoteOS?: OperatingSystem;
    readonly extensionHostKind: ExtensionHostKind;
}

export interface IInternalExtHostContext extends IExtHostContext {
    readonly internalExtensionService: IInternalExtensionService;
    /**
     * Whether the extension host can be reached. It cannot once it has exited, and while the
     * connection to a remote extension host is lost.
     */
    readonly isConnected: IObservable<boolean>;
    _setExtensionHostProxy(extensionHostProxy: IExtensionHostProxy): void;
    _setAllMainProxyIdentifiers(mainProxyIdentifiers: ProxyIdentifier<unknown>[]): void;
}

export type IExtHostNamedCustomer<T extends IDisposable> = [ProxyIdentifier<T>, IExtHostCustomerCtor<T>];

export type IExtHostCustomerCtor<T extends IDisposable> = IConstructorSignature<T, [IExtHostContext]>;

export function extHostNamedCustomer<T extends IDisposable>(id: ProxyIdentifier<T>) {
    return function <Services extends BrandedService[]>(ctor: {
        new (context: IExtHostContext, ...services: Services): T;
    }): void {
        ExtHostCustomersRegistryImpl.INSTANCE.registerNamedCustomer(id, ctor as IExtHostCustomerCtor<T>);
    };
}

export function extHostCustomer<T extends IDisposable, Services extends BrandedService[]>(ctor: {
    new (context: IExtHostContext, ...services: Services): T;
}): void {
    ExtHostCustomersRegistryImpl.INSTANCE.registerCustomer(ctor as IExtHostCustomerCtor<T>);
}

export const ExtHostCustomersRegistry = {
    getNamedCustomers(): IExtHostNamedCustomer<IDisposable>[] {
        return ExtHostCustomersRegistryImpl.INSTANCE.getNamedCustomers();
    },

    getCustomers(): IExtHostCustomerCtor<IDisposable>[] {
        return ExtHostCustomersRegistryImpl.INSTANCE.getCustomers();
    }
};

class ExtHostCustomersRegistryImpl {
    public static readonly INSTANCE = new ExtHostCustomersRegistryImpl();

    private _namedCustomers: IExtHostNamedCustomer<IDisposable>[];
    private _customers: IExtHostCustomerCtor<IDisposable>[];

    constructor() {
        this._namedCustomers = [];
        this._customers = [];
    }

    public registerNamedCustomer<T extends IDisposable>(id: ProxyIdentifier<T>, ctor: IExtHostCustomerCtor<T>): void {
        const entry: IExtHostNamedCustomer<T> = [id, ctor];
        this._namedCustomers.push(entry);
    }
    public getNamedCustomers(): IExtHostNamedCustomer<IDisposable>[] {
        return this._namedCustomers;
    }

    public registerCustomer<T extends IDisposable>(ctor: IExtHostCustomerCtor<T>): void {
        this._customers.push(ctor);
    }
    public getCustomers(): IExtHostCustomerCtor<IDisposable>[] {
        return this._customers;
    }
}
