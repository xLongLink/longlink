/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BugIndicatingError, onUnexpectedError } from '@/vs/base/common/errors.js';
import { hasKey, isDefined } from '@/vs/base/common/types.js';
import { IObservable, IObserver } from '@/vs/base/common/observableInternal/base.js';
import { DebugLocation } from '@/vs/base/common/observableInternal/debugLocation.js';
import { BaseObservable } from '@/vs/base/common/observableInternal/observables/baseObservable.js';
import { Derived, DerivedState } from '@/vs/base/common/observableInternal/observables/derivedImpl.js';
import { FromEventObservable } from '@/vs/base/common/observableInternal/observables/observableFromEvent.js';
import { ObservableValue } from '@/vs/base/common/observableInternal/observables/observableValue.js';
import { AutorunObserver, AutorunState } from '@/vs/base/common/observableInternal/reactions/autorunImpl.js';
import { TransactionImpl } from '@/vs/base/common/observableInternal/transaction.js';
import { formatValue } from '@/vs/base/common/observableInternal/logging/consoleObservableLogger.js';
import { IChangeInformation, IObservableLogger, LoggedAutorun } from '@/vs/base/common/observableInternal/logging/logging.js';
import {
    IObsDeclaration,
    ITransactionState,
    ObsDebuggerApi,
    ObserverInstanceState,
    ObsInstanceId,
    ObsStateUpdate
} from '@/vs/base/common/observableInternal/logging/debugger/debuggerApi.js';
import { registerDebugChannel } from '@/vs/base/common/observableInternal/logging/debugger/debuggerRpc.js';
import { deepAssign, deepAssignDeleteNulls, Throttler } from '@/vs/base/common/observableInternal/logging/debugger/utils.js';

interface IInstanceInfo {
    declarationId: number;
    instanceId: number;
}

interface IObservableInfo extends IInstanceInfo {
    listenerCount: number;
    lastValue: string | undefined;
    updateCount: number;
    changedObservables: Set<IObservable<unknown>>;
}

interface IAutorunInfo extends IInstanceInfo {
    updateCount: number;
    changedObservables: Set<IObservable<unknown>>;
}

export class DevToolsLogger implements IObservableLogger {
    private static _instance: DevToolsLogger | undefined = undefined;
    public static getInstance(): DevToolsLogger {
        if (DevToolsLogger._instance === undefined) {
            DevToolsLogger._instance = new DevToolsLogger();
        }
        return DevToolsLogger._instance;
    }

    private _declarationId = 0;
    private _instanceId = 0;

    private readonly _declarations = new Map</* declarationId + type */ string, IObsDeclaration>();
    private readonly _instanceInfos = new WeakMap<object, IObservableInfo | IAutorunInfo>();
    private readonly _aliveInstances = new Map<ObsInstanceId, IObservable<unknown> | LoggedAutorun>();
    private readonly _activeTransactions = new Set<TransactionImpl>();

    private readonly _channel = registerDebugChannel<ObsDebuggerApi>('observableDevTools', () => {
        return {
            notifications: {
                setDeclarationIdFilter: (_declarationIds) => {},
                logObservableValue: (observableId) => {
                    console.log('logObservableValue', observableId);
                },
                flushUpdates: () => {
                    this._flushUpdates();
                },
                resetUpdates: () => {
                    this._pendingChanges = null;
                    this._channel.api.notifications.handleChange(this._fullState, true);
                }
            },
            requests: {
                getDeclarations: () => {
                    const result: Record<string, IObsDeclaration> = {};
                    for (const decl of this._declarations.values()) {
                        result[decl.id] = decl;
                    }
                    return { decls: result };
                },
                getSummarizedInstances: () => {
                    return null!;
                },
                getObservableValueInfo: (instanceId) => {
                    const obs = this._aliveInstances.get(instanceId);
                    if (!(obs instanceof BaseObservable)) {
                        throw new BugIndicatingError('Expected an observable');
                    }
                    return {
                        observers: [...obs.debugGetObservers()].map((d) => this._formatObserver(d)).filter(isDefined)
                    };
                },
                getDerivedInfo: (instanceId) => {
                    const d = this._aliveInstances.get(instanceId);
                    if (!(d instanceof Derived)) {
                        throw new BugIndicatingError('Expected a derived observable');
                    }
                    return {
                        dependencies: [...d.debugGetState().dependencies]
                            .map((d) => this._formatObservable(d))
                            .filter(isDefined),
                        observers: [...d.debugGetObservers()].map((d) => this._formatObserver(d)).filter(isDefined)
                    };
                },
                getAutorunInfo: (instanceId) => {
                    const obs = this._aliveInstances.get(instanceId);
                    if (!(obs instanceof AutorunObserver)) {
                        throw new BugIndicatingError('Expected an autorun');
                    }
                    return {
                        dependencies: [...obs.debugGetState().dependencies]
                            .map((d) => this._formatObservable(d))
                            .filter(isDefined)
                    };
                },
                getTransactionState: () => {
                    return this.getTransactionState();
                },
                setValue: (instanceId, jsonValue) => {
                    const obs = this._aliveInstances.get(instanceId);

                    if (obs instanceof Derived) {
                        obs.debugSetValue(jsonValue);
                    } else if (obs instanceof ObservableValue) {
                        obs.debugSetValue(jsonValue);
                    } else if (obs instanceof FromEventObservable) {
                        obs.debugSetValue(jsonValue);
                    } else {
                        throw new BugIndicatingError('Observable is not supported');
                    }

                    const observers = [...obs.debugGetObservers()];
                    for (const d of observers) {
                        d.beginUpdate(obs);
                    }
                    for (const d of observers) {
                        d.handleChange(obs, undefined);
                    }
                    for (const d of observers) {
                        d.endUpdate(obs);
                    }
                },
                getValue: (instanceId) => {
                    const obs = this._aliveInstances.get(instanceId);
                    if (obs instanceof Derived) {
                        return formatValue(obs.debugGetState().value, 200);
                    } else if (obs instanceof ObservableValue) {
                        return formatValue(obs.debugGetState().value, 200);
                    }

                    return undefined;
                },
                logValue: (instanceId) => {
                    const obs = this._aliveInstances.get(instanceId);
                    if (obs && hasKey(obs, { get: true })) {
                        console.log('Logged Value:', obs.get());
                    } else {
                        throw new BugIndicatingError('Observable is not supported');
                    }
                },
                rerun: (instanceId) => {
                    const obs = this._aliveInstances.get(instanceId);
                    if (obs instanceof Derived) {
                        obs.debugRecompute();
                    } else if (obs instanceof AutorunObserver) {
                        obs.debugRerun();
                    } else {
                        throw new BugIndicatingError('Observable is not supported');
                    }
                }
            }
        };
    });

    private getTransactionState(): ITransactionState | undefined {
        const affected: ObserverInstanceState[] = [];
        const txs = [...this._activeTransactions];
        if (txs.length === 0) {
            return undefined;
        }
        const observerQueue = txs.flatMap((t) => t.debugGetUpdatingObservers() ?? []).map((o) => o.observer);
        const processedObservers = new Set<IObserver>();
        while (observerQueue.length > 0) {
            const observer = observerQueue.shift()!;
            if (processedObservers.has(observer)) {
                continue;
            }
            processedObservers.add(observer);

            const state = this._getInfo(observer, (d) => {
                if (!processedObservers.has(d)) {
                    observerQueue.push(d);
                }
            });

            if (state) {
                affected.push(state);
            }
        }

        return { names: txs.map((t) => t.getDebugName() ?? 'tx'), affected };
    }

    private _getObservableInfo(observable: IObservable<unknown>): IObservableInfo | undefined {
        const info = this._instanceInfos.get(observable);
        if (!info || !('listenerCount' in info)) {
            onUnexpectedError(new BugIndicatingError('No info found'));
            return undefined;
        }
        return info;
    }

    private _getAutorunInfo(autorun: LoggedAutorun): IAutorunInfo | undefined {
        const info = this._instanceInfos.get(autorun);
        if (!info) {
            onUnexpectedError(new BugIndicatingError('No info found'));
            return undefined;
        }
        return info;
    }

    private _getInfo(observer: IObserver, queue: (observer: IObserver) => void): ObserverInstanceState | undefined {
        if (observer instanceof Derived) {
            const observersToUpdate = [...observer.debugGetObservers()];
            for (const o of observersToUpdate) {
                queue(o);
            }

            const info = this._getObservableInfo(observer);
            if (!info) {
                return;
            }

            const observerState = observer.debugGetState();

            const base = {
                name: observer.debugName,
                instanceId: info.instanceId,
                updateCount: observerState.updateCount
            };
            const changedDependencies = [...info.changedObservables]
                .map((o) => this._instanceInfos.get(o)?.instanceId)
                .filter(isDefined);
            if (observerState.isComputing) {
                return {
                    ...base,
                    type: 'observable/derived',
                    state: 'updating',
                    changedDependencies,
                    initialComputation: false
                };
            }
            switch (observerState.state) {
                case DerivedState.initial:
                    return { ...base, type: 'observable/derived', state: 'noValue' };
                case DerivedState.upToDate:
                    return { ...base, type: 'observable/derived', state: 'upToDate' };
                case DerivedState.stale:
                    return { ...base, type: 'observable/derived', state: 'stale', changedDependencies };
                case DerivedState.dependenciesMightHaveChanged:
                    return { ...base, type: 'observable/derived', state: 'possiblyStale' };
            }
        } else if (observer instanceof AutorunObserver) {
            const info = this._getAutorunInfo(observer);
            if (!info) {
                return undefined;
            }

            const base = { name: observer.debugName, instanceId: info.instanceId, updateCount: info.updateCount };
            const changedDependencies = [...info.changedObservables].map((o) => this._instanceInfos.get(o)!.instanceId);
            if (observer.debugGetState().isRunning) {
                return { ...base, type: 'autorun', state: 'updating', changedDependencies };
            }
            switch (observer.debugGetState().state) {
                case AutorunState.upToDate:
                    return { ...base, type: 'autorun', state: 'upToDate' };
                case AutorunState.stale:
                    return { ...base, type: 'autorun', state: 'stale', changedDependencies };
                case AutorunState.dependenciesMightHaveChanged:
                    return { ...base, type: 'autorun', state: 'possiblyStale' };
            }
        }
        return undefined;
    }

    private _formatObservable(obs: IObservable<unknown>): { name: string; instanceId: ObsInstanceId } | undefined {
        const info = this._getObservableInfo(obs);
        if (!info) {
            return undefined;
        }
        return { name: obs.debugName, instanceId: info.instanceId };
    }

    private _formatObserver(obs: IObserver): { name: string; instanceId: ObsInstanceId } | undefined {
        if (obs instanceof Derived) {
            const info = this._getObservableInfo(obs);
            return info && { name: obs.toString(), instanceId: info.instanceId };
        }
        if (!(obs instanceof AutorunObserver)) {
            return undefined;
        }
        const autorunInfo = this._getAutorunInfo(obs);
        if (autorunInfo) {
            return { name: obs.toString(), instanceId: autorunInfo.instanceId };
        }

        return undefined;
    }

    private constructor() {
        DebugLocation.enable();
    }

    private _pendingChanges: ObsStateUpdate | null = null;
    private readonly _changeThrottler = new Throttler();

    private readonly _fullState = {};

    private _handleChange(update: ObsStateUpdate): void {
        deepAssignDeleteNulls(this._fullState, update);

        if (this._pendingChanges === null) {
            this._pendingChanges = update;
        } else {
            deepAssign(this._pendingChanges, update);
        }

        this._changeThrottler.throttle(this._flushUpdates, 10);
    }

    private readonly _flushUpdates = () => {
        if (this._pendingChanges !== null) {
            this._channel.api.notifications.handleChange(this._pendingChanges, false);
            this._pendingChanges = null;
        }
    };

    private _getDeclarationId(type: IObsDeclaration['type'], location: DebugLocation): number {
        if (!location) {
            return -1;
        }

        let decInfo = this._declarations.get(location.id);
        if (decInfo === undefined) {
            decInfo = {
                id: this._declarationId++,
                type,
                url: location.fileName,
                line: location.line,
                column: location.column
            };
            this._declarations.set(location.id, decInfo);

            this._handleChange({ decls: { [decInfo.id]: decInfo } });
        }
        return decInfo.id;
    }

    handleObservableCreated(observable: IObservable<unknown>, location: DebugLocation): void {
        const declarationId = this._getDeclarationId('observable/value', location);

        const info: IObservableInfo = {
            declarationId,
            instanceId: this._instanceId++,
            listenerCount: 0,
            lastValue: undefined,
            updateCount: 0,
            changedObservables: new Set()
        };
        this._instanceInfos.set(observable, info);
    }

    handleOnListenerCountChanged(observable: IObservable<unknown>, newCount: number): void {
        const info = this._getObservableInfo(observable);
        if (!info) {
            return;
        }

        if (info.listenerCount === 0 && newCount > 0) {
            const type: IObsDeclaration['type'] =
                observable instanceof Derived ? 'observable/derived' : 'observable/value';
            this._aliveInstances.set(info.instanceId, observable);
            this._handleChange({
                instances: {
                    [info.instanceId]: {
                        instanceId: info.instanceId,
                        declarationId: info.declarationId,
                        formattedValue: info.lastValue,
                        type,
                        name: observable.debugName
                    }
                }
            });
        } else if (info.listenerCount > 0 && newCount === 0) {
            this._handleChange({ instances: { [info.instanceId]: null } });
            this._aliveInstances.delete(info.instanceId);
        }
        info.listenerCount = newCount;
    }

    handleObservableUpdated(observable: IObservable<unknown>, changeInfo: IChangeInformation): void {
        if (observable instanceof Derived) {
            this._handleDerivedRecomputed(observable, changeInfo);
            return;
        }

        const info = this._getObservableInfo(observable);
        if (info) {
            if (changeInfo.didChange) {
                info.lastValue = formatValue(changeInfo.newValue, 30);
                if (info.listenerCount > 0) {
                    this._handleChange({ instances: { [info.instanceId]: { formattedValue: info.lastValue } } });
                }
            }
        }
    }

    handleAutorunCreated(autorun: LoggedAutorun, location: DebugLocation): void {
        const declarationId = this._getDeclarationId('autorun', location);
        const info: IAutorunInfo = {
            declarationId,
            instanceId: this._instanceId++,
            updateCount: 0,
            changedObservables: new Set()
        };
        this._instanceInfos.set(autorun, info);
        this._aliveInstances.set(info.instanceId, autorun);
        if (info) {
            this._handleChange({
                instances: {
                    [info.instanceId]: {
                        instanceId: info.instanceId,
                        declarationId: info.declarationId,
                        runCount: 0,
                        type: 'autorun',
                        name: autorun.debugName
                    }
                }
            });
        }
    }
    handleAutorunDisposed(autorun: LoggedAutorun): void {
        const info = this._getAutorunInfo(autorun);
        if (!info) {
            return;
        }

        this._handleChange({ instances: { [info.instanceId]: null } });
        this._instanceInfos.delete(autorun);
        this._aliveInstances.delete(info.instanceId);
    }
    handleAutorunDependencyChanged(autorun: LoggedAutorun, observable: IObservable<unknown>, _change: unknown): void {
        const info = this._getAutorunInfo(autorun);
        if (!info) {
            return;
        }

        info.changedObservables.add(observable);
    }
    handleAutorunStarted(_autorun: LoggedAutorun): void {}
    handleAutorunFinished(autorun: LoggedAutorun): void {
        const info = this._getAutorunInfo(autorun);
        if (!info) {
            return;
        }

        info.changedObservables.clear();
        info.updateCount++;
        this._handleChange({ instances: { [info.instanceId]: { runCount: info.updateCount } } });
    }

    handleDerivedDependencyChanged(
        derived: IObservable<unknown>,
        observable: IObservable<unknown>,
        _change: unknown
    ): void {
        const info = this._getObservableInfo(derived);
        if (info) {
            info.changedObservables.add(observable);
        }
    }
    _handleDerivedRecomputed(observable: Derived<unknown, unknown, unknown>, changeInfo: IChangeInformation): void {
        const info = this._getObservableInfo(observable);
        if (!info) {
            return;
        }

        const formattedValue = formatValue(changeInfo.newValue, 30);
        info.updateCount++;
        info.changedObservables.clear();

        info.lastValue = formattedValue;
        if (info.listenerCount > 0) {
            this._handleChange({
                instances: {
                    [info.instanceId]: { formattedValue: formattedValue, recomputationCount: info.updateCount }
                }
            });
        }
    }
    handleDerivedCleared(observable: IObservable<unknown>): void {
        const info = this._getObservableInfo(observable);
        if (!info) {
            return;
        }

        info.lastValue = undefined;
        info.changedObservables.clear();
        if (info.listenerCount > 0) {
            this._handleChange({ instances: { [info.instanceId]: { formattedValue: undefined } } });
        }
    }
    handleBeginTransaction(transaction: TransactionImpl): void {
        this._activeTransactions.add(transaction);
    }
    handleEndTransaction(transaction: TransactionImpl): void {
        this._activeTransactions.delete(transaction);
    }
}
