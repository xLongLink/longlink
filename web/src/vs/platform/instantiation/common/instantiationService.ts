/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { GlobalIdleValue } from '@vswork/core/common/async.js';
import { illegalState } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import { DisposableStore, dispose, IDisposable, isDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { LinkedList } from '@vswork/core/common/linkedList.js';

import { SyncDescriptor, SyncDescriptor0 } from '@/vs/platform/instantiation/common/descriptors.js';
import { Graph } from '@/vs/platform/instantiation/common/graph.js';
import {
    _util,
    GetLeadingNonServiceArgs,
    IInstantiationService,
    ServiceIdentifier,
    ServicesAccessor
} from '@/vs/platform/instantiation/common/instantiation.js';
import { ServiceCollection } from '@/vs/platform/instantiation/common/serviceCollection.js';

// TRACING
const _enableAllTracing = false;

// || "TRUE" // DO NOT CHECK IN!
class CyclicDependencyError extends Error {
    constructor(graph: Pick<Graph<unknown>, 'findCycleSlow' | 'toString'>) {
        super('cyclic dependency between services');
        this.message = graph.findCycleSlow() ?? `UNABLE to detect cycle, dumping graph: \n${graph.toString()}`;
    }
}

export class InstantiationService implements IInstantiationService {
    declare readonly _serviceBrand: undefined;

    readonly _globalGraph?: Graph<string>;
    private _globalGraphImplicitDependency?: string;

    private _isDisposed = false;
    private readonly _servicesToMaybeDispose = new Set<unknown>();
    private readonly _children = new Set<InstantiationService>();

    constructor(
        private readonly _services: ServiceCollection = new ServiceCollection(),
        private readonly _strict: boolean = false,
        private readonly _parent?: InstantiationService,
        private readonly _enableTracing: boolean = _enableAllTracing
    ) {
        this._services.set(IInstantiationService, this);
        this._globalGraph = _enableTracing ? (_parent?._globalGraph ?? new Graph((e) => e)) : undefined;
    }

    dispose(): void {
        if (!this._isDisposed) {
            this._isDisposed = true;
            // dispose all child services
            dispose(this._children);
            this._children.clear();

            // dispose all services created by this service
            for (const candidate of this._servicesToMaybeDispose) {
                if (isDisposable(candidate)) {
                    candidate.dispose();
                }
            }
            this._servicesToMaybeDispose.clear();
        }
    }

    private _throwIfDisposed(): void {
        if (this._isDisposed) {
            throw new Error('InstantiationService has been disposed');
        }
    }

    createChild(services: ServiceCollection, store?: DisposableStore): IInstantiationService {
        this._throwIfDisposed();

        const children = this._children;
        const result = new (class extends InstantiationService {
            override dispose(): void {
                children.delete(result);
                super.dispose();
            }
        })(services, this._strict, this, this._enableTracing);
        this._children.add(result);

        store?.add(result);
        return result;
    }

    invokeFunction<R, TS extends unknown[] = []>(fn: (accessor: ServicesAccessor, ...args: TS) => R, ...args: TS): R {
        this._throwIfDisposed();

        const _trace = Trace.traceInvocation(this._enableTracing, fn);
        let _done = false;
        try {
            const accessor: ServicesAccessor = {
                get: <T>(id: ServiceIdentifier<T>) => {
                    if (_done) {
                        throw illegalState('service accessor is only valid during the invocation of its target method');
                    }

                    const result = this._getOrCreateServiceInstance(id, _trace);
                    if (!result) {
                        this._throwIfStrict(`[invokeFunction] unknown service '${String(id)}'`, false);
                    }
                    return result;
                }
            };
            return fn(accessor, ...args);
        } finally {
            _done = true;
            _trace.stop();
        }
    }

    createInstance<T>(descriptor: SyncDescriptor0<T>): T;
    createInstance<T>(descriptor: SyncDescriptor<T>, ...args: unknown[]): T;
    createInstance<Ctor extends new (...args: never[]) => unknown, R extends InstanceType<Ctor>>(
        ctor: Ctor,
        ...args: GetLeadingNonServiceArgs<ConstructorParameters<Ctor>>
    ): R;
    createInstance(
        ctorOrDescriptor: SyncDescriptor0<unknown> | SyncDescriptor<unknown> | SyncDescriptor<unknown>['ctor'],
        ...rest: unknown[]
    ): unknown {
        this._throwIfDisposed();

        const ctor = typeof ctorOrDescriptor === 'function' ? ctorOrDescriptor : ctorOrDescriptor.ctor;
        const args = ctorOrDescriptor instanceof SyncDescriptor ? ctorOrDescriptor.staticArguments.concat(rest) : rest;
        const _trace = Trace.traceCreation(this._enableTracing, ctor);
        const result = this._createInstance(ctor, args, _trace);
        _trace.stop();
        return result;
    }

    private _createInstance(ctor: SyncDescriptor<unknown>['ctor'], args: unknown[] = [], _trace: Trace): unknown {
        // arguments defined by service decorators
        const serviceDependencies = _util.getServiceDependencies(ctor).sort((a, b) => a.index - b.index);
        const serviceArgs: unknown[] = [];
        for (const dependency of serviceDependencies) {
            const service = this._getOrCreateServiceInstance(dependency.id, _trace);
            if (!service) {
                this._throwIfStrict(
                    `[createInstance] ${ctor.name} depends on UNKNOWN service ${String(dependency.id)}.`,
                    false
                );
            }
            serviceArgs.push(service);
        }

        const firstServiceArgPos = serviceDependencies.length > 0 ? serviceDependencies[0].index : args.length;

        // check for argument mismatches, adjust static args if needed
        if (args.length !== firstServiceArgPos) {
            console.trace(
                `[createInstance] First service dependency of ${ctor.name} at position ${firstServiceArgPos + 1} conflicts with ${args.length} static arguments`
            );

            const delta = firstServiceArgPos - args.length;
            if (delta > 0) {
                args = args.concat(new Array(delta));
            } else {
                args = args.slice(0, firstServiceArgPos);
            }
        }

        // now create the instance
        return Reflect.construct(ctor, args.concat(serviceArgs));
    }

    private _setCreatedServiceInstance<T>(id: ServiceIdentifier<T>, instance: T): void {
        if (this._services.get(id) instanceof SyncDescriptor) {
            this._services.set(id, instance);
        } else if (this._parent) {
            this._parent._setCreatedServiceInstance(id, instance);
        } else {
            throw new Error('illegalState - setting UNKNOWN service instance');
        }
    }

    private _getServiceInstanceOrDescriptor<T>(id: ServiceIdentifier<T>): T | SyncDescriptor<T> {
        const instanceOrDesc = this._services.get(id);
        if (!instanceOrDesc && this._parent) {
            return this._parent._getServiceInstanceOrDescriptor(id);
        } else {
            return instanceOrDesc;
        }
    }

    protected _getOrCreateServiceInstance<T>(id: ServiceIdentifier<T>, _trace: Trace): T {
        if (this._globalGraph && this._globalGraphImplicitDependency) {
            this._globalGraph.insertEdge(this._globalGraphImplicitDependency, String(id));
        }
        const thing = this._getServiceInstanceOrDescriptor(id);
        if (thing instanceof SyncDescriptor) {
            return this._safeCreateAndCacheServiceInstance(id, thing, _trace.branch(id, true));
        } else {
            _trace.branch(id, false);
            return thing;
        }
    }

    private readonly _activeInstantiations = new Set<ServiceIdentifier<unknown>>();

    private _safeCreateAndCacheServiceInstance<T>(id: ServiceIdentifier<T>, desc: SyncDescriptor<T>, _trace: Trace): T {
        if (this._activeInstantiations.has(id)) {
            throw new Error(`illegal state - RECURSIVELY instantiating service '${String(id)}'`);
        }
        this._activeInstantiations.add(id);
        try {
            return this._createAndCacheServiceInstance(id, desc, _trace);
        } finally {
            this._activeInstantiations.delete(id);
        }
    }

    private _createAndCacheServiceInstance<T>(id: ServiceIdentifier<T>, desc: SyncDescriptor<T>, _trace: Trace): T {
        type Triple = { id: ServiceIdentifier<unknown>; desc: SyncDescriptor<unknown>; _trace: Trace };
        const graph = new Graph<Triple>((data) => data.id.toString());

        let cycleCount = 0;
        const stack: Triple[] = [{ id, desc, _trace }];
        const seen = new Set<string>();
        while (stack.length) {
            const item = stack.pop()!;

            if (seen.has(String(item.id))) {
                continue;
            }
            seen.add(String(item.id));

            graph.lookupOrInsertNode(item);

            // a weak but working heuristic for cycle checks
            if (cycleCount++ > 1000) {
                throw new CyclicDependencyError(graph);
            }

            // check all dependencies for existence and if they need to be created first
            for (const dependency of _util.getServiceDependencies(item.desc.ctor)) {
                const instanceOrDesc = this._getServiceInstanceOrDescriptor(dependency.id);
                if (!instanceOrDesc) {
                    this._throwIfStrict(
                        `[createInstance] ${String(id)} depends on ${String(dependency.id)} which is NOT registered.`,
                        true
                    );
                }

                // take note of all service dependencies
                this._globalGraph?.insertEdge(String(item.id), String(dependency.id));

                if (instanceOrDesc instanceof SyncDescriptor) {
                    const d = {
                        id: dependency.id,
                        desc: instanceOrDesc,
                        _trace: item._trace.branch(dependency.id, true)
                    };
                    graph.insertEdge(item, d);
                    stack.push(d);
                }
            }
        }

        while (true) {
            const roots = graph.roots();

            // if there is no more roots but still
            // nodes in the graph we have a cycle
            if (roots.length === 0) {
                if (!graph.isEmpty()) {
                    throw new CyclicDependencyError(graph);
                }
                break;
            }

            for (const { data } of roots) {
                // Repeat the check for this still being a service sync descriptor. That's because
                // instantiating a dependency might have side-effect and recursively trigger instantiation
                // so that some dependencies are now fulfilled already.
                const instanceOrDesc = this._getServiceInstanceOrDescriptor(data.id);
                if (instanceOrDesc instanceof SyncDescriptor) {
                    // create instance and overwrite the service collections
                    const instance = this._createServiceInstanceWithOwner(
                        data.id,
                        data.desc.ctor,
                        data.desc.staticArguments,
                        data.desc.supportsDelayedInstantiation,
                        data._trace
                    );
                    this._setCreatedServiceInstance(data.id, instance);
                }
                graph.removeNode(data);
            }
        }
        const instance = this._getServiceInstanceOrDescriptor(id);
        if (instance instanceof SyncDescriptor) {
            throw new Error(`Service ${String(id)} was not instantiated`);
        }
        return instance;
    }

    private _createServiceInstanceWithOwner(
        id: ServiceIdentifier<unknown>,
        ctor: SyncDescriptor<unknown>['ctor'],
        args: unknown[] = [],
        supportsDelayedInstantiation: boolean,
        _trace: Trace
    ): unknown {
        if (this._services.get(id) instanceof SyncDescriptor) {
            return this._createServiceInstance(
                id,
                ctor,
                args,
                supportsDelayedInstantiation,
                _trace,
                this._servicesToMaybeDispose
            );
        } else if (this._parent) {
            return this._parent._createServiceInstanceWithOwner(id, ctor, args, supportsDelayedInstantiation, _trace);
        } else {
            throw new Error(`illegalState - creating UNKNOWN service instance ${ctor.name}`);
        }
    }

    private _createServiceInstance(
        id: ServiceIdentifier<unknown>,
        ctor: SyncDescriptor<unknown>['ctor'],
        args: unknown[],
        supportsDelayedInstantiation: boolean,
        _trace: Trace,
        disposeBucket: Set<unknown>
    ): unknown {
        if (!supportsDelayedInstantiation) {
            // eager instantiation
            const result = this._createInstance(ctor, args, _trace);
            disposeBucket.add(result);
            return result;
        } else {
            const child = new InstantiationService(undefined, this._strict, this, this._enableTracing);
            child._globalGraphImplicitDependency = String(id);

            type EarlyListenerData = { listener: Parameters<Event<unknown>>; disposable?: IDisposable };

            // Return a proxy object that's backed by an idle value. That
            // strategy is to instantiate services in our idle time or when actually
            // needed but not when injected into a consumer

            // return "empty events" when the service isn't instantiated yet
            const earlyListeners = new Map<string, LinkedList<EarlyListenerData>>();

            function isEvent(value: unknown): value is Event<unknown> {
                return typeof value === 'function';
            }
            const idle = new GlobalIdleValue(() => {
                const result = child._createInstance(ctor, args, _trace);
                if ((typeof result !== 'object' || result === null) && typeof result !== 'function') {
                    throw new TypeError('Expected a service object');
                }

                // early listeners that we kept are now being subscribed to
                // the real service
                for (const [key, values] of earlyListeners) {
                    const candidate: unknown = Reflect.get(result, key);
                    if (isEvent(candidate)) {
                        for (const value of values) {
                            value.disposable = candidate.apply(result, value.listener);
                        }
                    }
                }
                earlyListeners.clear();
                disposeBucket.add(result);
                return result;
            });
            const target: Record<PropertyKey, unknown> = { __proto__: null };
            return new Proxy(target, {
                get(target, key): unknown {
                    if (!idle.isInitialized) {
                        // looks like an event
                        if (typeof key === 'string' && (key.startsWith('onDid') || key.startsWith('onWill'))) {
                            let list = earlyListeners.get(key);
                            if (!list) {
                                list = new LinkedList();
                                earlyListeners.set(key, list);
                            }
                            const event: Event<unknown> = (callback, thisArg, disposables) => {
                                if (idle.isInitialized) {
                                    const service = idle.value;
                                    const candidate: unknown = Reflect.get(service, key);
                                    if (!isEvent(candidate)) {
                                        throw new TypeError(`Expected event ${key}`);
                                    }
                                    return candidate.call(service, callback, thisArg, disposables);
                                } else {
                                    const entry: EarlyListenerData = {
                                        listener: [callback, thisArg, disposables],
                                        disposable: undefined
                                    };
                                    const rm = list.push(entry);
                                    const result = toDisposable(() => {
                                        rm();
                                        entry.disposable?.dispose();
                                    });
                                    return result;
                                }
                            };
                            return event;
                        }
                    }

                    // value already exists
                    if (Reflect.has(target, key)) {
                        return target[key];
                    }

                    // create value
                    const obj = idle.value;
                    const prop: unknown = Reflect.get(obj, key);
                    if (typeof prop !== 'function') {
                        return prop;
                    }
                    const bound: unknown = prop.bind(obj);
                    target[key] = bound;
                    return bound;
                },
                set(_target, p, value: unknown): boolean {
                    return Reflect.set(idle.value, p, value);
                },
                getPrototypeOf(): object | null {
                    const prototype: unknown = Reflect.get(ctor, 'prototype');
                    if (typeof prototype === 'object' || typeof prototype === 'function') {
                        return prototype;
                    }
                    throw new TypeError('Invalid service prototype');
                }
            });
        }
    }

    private _throwIfStrict(msg: string, printWarning: boolean): void {
        if (printWarning) {
            console.warn(msg);
        }
        if (this._strict) {
            throw new Error(msg);
        }
    }
}

//#region -- tracing ---

const enum TraceType {
    None = 0,
    Creation = 1,
    Invocation = 2,
    Branch = 3
}

export class Trace {
    static all = new Set<string>();

    private static readonly _None = new (class extends Trace {
        constructor() {
            super(TraceType.None, null);
        }
        override stop() {}
        override branch() {
            return this;
        }
    })();

    static traceInvocation(_enableTracing: boolean, ctor: { readonly name: string }): Trace {
        return !_enableTracing
            ? Trace._None
            : new Trace(TraceType.Invocation, ctor.name || new Error().stack!.split('\n').slice(3, 4).join('\n'));
    }

    static traceCreation(_enableTracing: boolean, ctor: { readonly name: string }): Trace {
        return !_enableTracing ? Trace._None : new Trace(TraceType.Creation, ctor.name);
    }

    private static _totals: number = 0;
    private readonly _start: number = Date.now();
    private readonly _dep: [ServiceIdentifier<unknown>, boolean, Trace?][] = [];

    private constructor(
        readonly type: TraceType,
        readonly name: string | null
    ) {}

    branch(id: ServiceIdentifier<unknown>, first: boolean): Trace {
        const child = new Trace(TraceType.Branch, id.toString());
        this._dep.push([id, first, child]);
        return child;
    }

    stop() {
        const dur = Date.now() - this._start;
        Trace._totals += dur;

        let causedCreation = false;

        function printChild(n: number, trace: Trace) {
            const res: string[] = [];
            const prefix = new Array(n + 1).join('\t');
            for (const [id, first, child] of trace._dep) {
                if (first && child) {
                    causedCreation = true;
                    res.push(`${prefix}CREATES -> ${String(id)}`);
                    const nested = printChild(n + 1, child);
                    if (nested) {
                        res.push(nested);
                    }
                } else {
                    res.push(`${prefix}uses -> ${String(id)}`);
                }
            }
            return res.join('\n');
        }

        const lines = [
            `${this.type === TraceType.Creation ? 'CREATE' : 'CALL'} ${this.name}`,
            `${printChild(1, this)}`,
            `DONE, took ${dur.toFixed(2)}ms (grand total ${Trace._totals.toFixed(2)}ms)`
        ];

        if (dur > 2 || causedCreation) {
            Trace.all.add(lines.join('\n'));
        }
    }
}

//#endregion
