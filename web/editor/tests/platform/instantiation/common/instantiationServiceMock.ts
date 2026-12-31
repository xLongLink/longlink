/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DisposableStore, IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import * as sinon from 'sinon';

import { SyncDescriptor, SyncDescriptor0 } from '../../../../../src/vs/platform/instantiation/common/descriptors.js';
import {
    GetLeadingNonServiceArgs,
    ServiceIdentifier,
    ServicesAccessor
} from '../../../../../src/vs/platform/instantiation/common/instantiation.js';
import { InstantiationService, Trace } from '../../../../../src/vs/platform/instantiation/common/instantiationService.js';
import { ServiceCollection } from '../../../../../src/vs/platform/instantiation/common/serviceCollection.js';

type Constructor<T> = new (...args: never[]) => T;
type Method = (...args: never[]) => unknown;
type StubResult<V> = V extends Method | Constructor<unknown> ? sinon.SinonSpy : sinon.SinonStub;

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
}

function isConstructor(value: unknown): value is Constructor<object> {
    return typeof value === 'function' && 'prototype' in value;
}

function hasMethod<K extends string>(value: unknown, key: K): value is Record<K, () => void> {
    return (isObject(value) || typeof value === 'function') && typeof Reflect.get(value, key) === 'function';
}

export class TestInstantiationService extends InstantiationService implements IDisposable, ServicesAccessor {
    private readonly _classStubs = new Map<Constructor<unknown>, unknown>();
    private readonly _parentTestService: TestInstantiationService | undefined;

    constructor(
        private _serviceCollection: ServiceCollection = new ServiceCollection(),
        strict: boolean = false,
        parent?: InstantiationService,
        private _properDispose?: boolean
    ) {
        super(_serviceCollection, strict, parent);

        if (parent instanceof TestInstantiationService) {
            this._parentTestService = parent;
        }
    }

    public get<T>(service: ServiceIdentifier<T>): T {
        return super._getOrCreateServiceInstance(service, Trace.traceCreation(false, TestInstantiationService));
    }

    public set<T>(service: ServiceIdentifier<T>, instance: T): T;
    public set<T>(service: ServiceIdentifier<T>, instance: T): T | SyncDescriptor<T> {
        return this._serviceCollection.set(service, instance);
    }

    public mock<T>(service: ServiceIdentifier<T>): T | sinon.SinonMock {
        return sinon.mock(service);
    }

    public stubInstance<T>(ctor: Constructor<T>, instance: Partial<T>): void {
        this._classStubs.set(ctor, instance);
    }

    protected _getClassStub(ctor: Constructor<unknown>): unknown {
        return this._classStubs.get(ctor) ?? this._parentTestService?._getClassStub(ctor);
    }

    public override createInstance<T>(descriptor: SyncDescriptor0<T>): T;
    public override createInstance<Ctor extends Constructor<unknown>, R extends InstanceType<Ctor>>(
        ctor: Ctor,
        ...args: GetLeadingNonServiceArgs<ConstructorParameters<Ctor>>
    ): R;
    public override createInstance<Ctor extends Constructor<unknown>>(
        ctorOrDescriptor: Ctor | SyncDescriptor0<unknown>,
        ...rest: GetLeadingNonServiceArgs<ConstructorParameters<Ctor>>
    ): unknown {
        if (typeof ctorOrDescriptor !== 'function') {
            return super.createInstance(ctorOrDescriptor);
        }
        return this._getClassStub(ctorOrDescriptor) ?? super.createInstance(ctorOrDescriptor, ...rest);
    }

    public stub<T>(service: ServiceIdentifier<T>, obj: Partial<NoInfer<T>> | Constructor<unknown> | Method): T;
    public stub<T, V>(
        service: ServiceIdentifier<T>,
        obj: Partial<NoInfer<T>> | Constructor<unknown> | Method,
        property: string,
        value: V
    ): StubResult<V>;
    public stub<T, V>(service: ServiceIdentifier<T>, property: string, value: V): StubResult<V>;
    public stub(id: ServiceIdentifier<unknown>, target: unknown, propertyOrValue?: unknown, value?: unknown): unknown {
        return typeof target === 'string'
            ? this._stub(id, undefined, target, propertyOrValue)
            : this._stub(id, target, typeof propertyOrValue === 'string' ? propertyOrValue : undefined, value);
    }

    public stubPromise<T>(service?: ServiceIdentifier<T>, fnProperty?: string, value?: unknown): T | sinon.SinonStub;
    public stubPromise<T, V>(
        service?: ServiceIdentifier<T>,
        target?: unknown,
        fnProperty?: string,
        value?: V
    ): StubResult<V>;
    public stubPromise(
        id?: ServiceIdentifier<unknown>,
        target?: unknown,
        propertyOrValue?: unknown,
        value?: unknown
    ): unknown {
        if (!id) {
            throw new TypeError('Missing service identifier');
        }
        if (typeof target === 'string') {
            return this._stub(id, undefined, target, Promise.resolve(propertyOrValue));
        }
        return typeof propertyOrValue === 'string'
            ? this._stub(id, target, propertyOrValue, Promise.resolve(value))
            : this._stub(id, target);
    }

    public spy<T>(service: ServiceIdentifier<T>, fnProperty: string): sinon.SinonSpy {
        const spy = sinon.spy();
        this.stub(service, fnProperty, spy);
        return spy;
    }

    private _stub(id: ServiceIdentifier<unknown>, target: unknown, property?: string, value?: unknown): unknown {
        const service = this._getOrCreateStub(id, target, property);
        if (!property) {
            return service;
        }
        const current = service[property];
        if (!current) {
            service[property] = value;
            return service;
        }
        if (hasMethod(current, 'restore') && Object.hasOwn(current, 'restore')) {
            current.restore();
        }
        const replacement =
            typeof value === 'function'
                ? 'callCount' in value
                    ? value
                    : sinon.spy(value)
                : value
                  ? sinon.stub().returns(value)
                  : sinon.stub();
        service[property] = replacement;
        return replacement;
    }

    private _getOrCreateStub(
        id: ServiceIdentifier<unknown>,
        target: unknown,
        property?: string
    ): Record<string, unknown> {
        const current = this._serviceCollection.get(id);
        if ((!target || property) && isObject(current) && isObject(current.sinonOptions) && current.sinonOptions.stub) {
            return current;
        }
        const service = isConstructor(target) ? sinon.createStubInstance(target) : target;
        if (!isObject(service)) {
            throw new TypeError('Expected a service instance or constructor');
        }
        service.sinonOptions = { stub: true };
        this._serviceCollection.set(id, service);
        return service;
    }

    override createChild(services: ServiceCollection): TestInstantiationService {
        return new TestInstantiationService(services, false, this);
    }

    override dispose() {
        sinon.restore();
        if (this._properDispose) {
            super.dispose();
        }
    }
}

export type ServiceIdCtorPair<T> = [id: ServiceIdentifier<T>, ctorOrInstance: T | Constructor<T>];

export function createServices(
    disposables: DisposableStore,
    services: ServiceIdCtorPair<unknown>[]
): TestInstantiationService {
    const serviceCollection = new ServiceCollection();
    const serviceIdentifiers: ServiceIdentifier<unknown>[] = [];
    for (const [id, service] of services) {
        if (!serviceCollection.has(id)) {
            serviceCollection.set(id, isConstructor(service) ? new SyncDescriptor(service) : service);
        }
        serviceIdentifiers.push(id);
    }

    const instantiationService = disposables.add(new TestInstantiationService(serviceCollection, true));
    disposables.add(
        toDisposable(() => {
            for (const id of serviceIdentifiers) {
                const instanceOrDescriptor = serviceCollection.get(id);
                if (hasMethod(instanceOrDescriptor, 'dispose')) {
                    instanceOrDescriptor.dispose();
                }
            }
        })
    );
    return instantiationService;
}
