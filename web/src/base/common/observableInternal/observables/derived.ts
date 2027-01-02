/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IObservable, IObservableWithChange, IReader, ISettableObservable, ITransaction } from '@/base/common/observableInternal/base.js';
import { IChangeTracker } from '@/base/common/observableInternal/changeTracker.js';
import { EqualityComparer, IDisposable, strictEquals } from '@/base/common/observableInternal/commonFacade/deps.js';
import { DebugLocation } from '@/base/common/observableInternal/debugLocation.js';
import { DebugNameData, DebugOwner, IDebugNameData } from '@/base/common/observableInternal/debugName.js';
import { _setDerivedOpts } from '@/base/common/observableInternal/observables/baseObservable.js';
import { Derived, DerivedWithSetter, IDerivedReader } from '@/base/common/observableInternal/observables/derivedImpl.js';

/**
 * Creates an observable that is derived from other observables.
 * The value is only recomputed when absolutely needed.
 *
 * {@link computeFn} should start with a JS Doc using `@description` to name the derived.
 */
export function derived<T, TChange = void>(
    computeFn: (reader: IDerivedReader<TChange>, debugLocation?: DebugLocation) => T
): IObservableWithChange<T, TChange>;
export function derived<T, TChange = void>(
    owner: DebugOwner,
    computeFn: (reader: IDerivedReader<TChange>) => T,
    debugLocation?: DebugLocation
): IObservableWithChange<T, TChange>;
export function derived<T, TChange = void>(
    ...args:
        | [computeFn: (reader: IDerivedReader<TChange>) => T]
        | [owner: DebugOwner, computeFn: (reader: IDerivedReader<TChange>) => T, debugLocation?: DebugLocation]
): IObservable<T> {
    const owner = args.length === 1 ? undefined : args[0];
    const computeFn = args.length === 1 ? args[0] : args[1];
    const debugLocation = args[2] ?? DebugLocation.ofCaller();
    return new Derived(
        new DebugNameData(owner, undefined, computeFn),
        computeFn,
        undefined,
        undefined,
        strictEquals,
        debugLocation
    );
}

export function derivedWithSetter<T>(
    owner: DebugOwner | undefined,
    computeFn: (reader: IReader) => T,
    setter: (value: T, transaction: ITransaction | undefined) => void,
    debugLocation = DebugLocation.ofCaller()
): ISettableObservable<T> {
    return new DerivedWithSetter(
        new DebugNameData(owner, undefined, computeFn),
        computeFn,
        undefined,
        undefined,
        strictEquals,
        setter,
        debugLocation
    );
}

export function derivedOpts<T>(
    options: IDebugNameData & { equalsFn?: EqualityComparer<T>; onLastObserverRemoved?: () => void },
    computeFn: (reader: IReader) => T,
    debugLocation = DebugLocation.ofCaller()
): IObservable<T> {
    return new Derived(
        new DebugNameData(options.owner, options.debugName, options.debugReferenceFn),
        computeFn,
        undefined,
        options.onLastObserverRemoved,
        options.equalsFn ?? strictEquals,
        debugLocation
    );
}
_setDerivedOpts(derivedOpts);

/**
 * Represents an observable that is derived from other observables.
 * The value is only recomputed when absolutely needed.
 *
 * {@link computeFn} should start with a JS Doc using `@description` to name the derived.
 *
 * Use `createEmptyChangeSummary` to create a "change summary" that can collect the changes.
 * Use `handleChange` to add a reported change to the change summary.
 * The compute function is given the last change summary.
 * The change summary is discarded after the compute function was called.
 *
 * @see derived
 */
export function derivedHandleChanges<T, TDelta, TChangeSummary>(
    options: IDebugNameData & { changeTracker: IChangeTracker<TChangeSummary>; equalityComparer?: EqualityComparer<T> },
    computeFn: (reader: IDerivedReader<TDelta>, changeSummary: TChangeSummary) => T,
    debugLocation = DebugLocation.ofCaller()
): IObservableWithChange<T, TDelta> {
    return new Derived(
        new DebugNameData(options.owner, options.debugName, undefined),
        computeFn,
        options.changeTracker,
        undefined,
        options.equalityComparer ?? strictEquals,
        debugLocation
    );
}

export function derivedDisposable<T extends IDisposable | undefined>(computeFn: (reader: IReader) => T): IObservable<T>;
export function derivedDisposable<T extends IDisposable | undefined>(
    owner: DebugOwner,
    computeFn: (reader: IReader) => T
): IObservable<T>;
export function derivedDisposable<T extends IDisposable | undefined>(
    ...args:
        | [computeFn: (reader: IReader) => T]
        | [owner: DebugOwner, computeFn: (reader: IReader) => T, debugLocation?: DebugLocation]
): IObservable<T> {
    const owner = args.length === 1 ? undefined : args[0];
    const computeFn = args.length === 1 ? args[0] : args[1];
    const debugLocation = args[2] ?? DebugLocation.ofCaller();
    return new Derived(
        new DebugNameData(owner, undefined, computeFn),
        (r) => {
            const result = computeFn(r);
            if (result) {
                r.store.add(result);
            }
            return result;
        },
        undefined,
        undefined,
        strictEquals,
        debugLocation
    );
}
