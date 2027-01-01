/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IObservable, IReader } from '@/vs/base/common/observableInternal/base.js';
import { CancellationError, CancellationToken, CancellationTokenSource } from '@/vs/base/common/observableInternal/commonFacade/cancellation.js';
import { IDisposable, strictEquals } from '@/vs/base/common/observableInternal/commonFacade/deps.js';
import { DebugLocation } from '@/vs/base/common/observableInternal/debugLocation.js';
import { DebugNameData } from '@/vs/base/common/observableInternal/debugName.js';
import { Derived } from '@/vs/base/common/observableInternal/observables/derivedImpl.js';
import { autorun } from '@/vs/base/common/observableInternal/reactions/autorun.js';

/**
 * Resolves the promise when the observables state matches the predicate.
 */
export function waitForState<T>(observable: IObservable<T | null | undefined>): Promise<T>;
export function waitForState<T, TState extends T>(
    observable: IObservable<T>,
    predicate: (state: T) => state is TState,
    isError?: (state: T) => unknown,
    cancellationToken?: CancellationToken
): Promise<TState>;
export function waitForState<T>(
    observable: IObservable<T>,
    predicate: (state: T) => boolean,
    isError?: (state: T) => unknown,
    cancellationToken?: CancellationToken
): Promise<T>;
export function waitForState<T>(
    observable: IObservable<T>,
    predicate?: (state: T) => boolean,
    isError?: (state: T) => unknown,
    cancellationToken?: CancellationToken
): Promise<T> {
    if (!predicate) {
        predicate = (state) => state !== null && state !== undefined;
    }
    const pending = Promise.withResolvers<T>();
    try {
        let isImmediateRun = true;
        let shouldDispose = false;
        let cancellationListener: IDisposable | undefined;
        const stateObs = observable.map((state) => {
            /** @description waitForState.state */
            return { isFinished: predicate(state), error: isError?.(state), state };
        });
        const d = autorun((reader) => {
            /** @description waitForState */
            const { isFinished, error, state } = stateObs.read(reader);
            if (isFinished || error) {
                if (isImmediateRun) {
                    // The variable `d` is not initialized yet
                    shouldDispose = true;
                } else {
                    d.dispose();
                    // A long-lived token would otherwise keep this listener, and the observable it captures, until it is cancelled.
                    cancellationListener?.dispose();
                }
                if (error) {
                    pending.reject(error === true ? state : error);
                } else {
                    pending.resolve(state);
                }
            }
        });
        isImmediateRun = false;
        if (shouldDispose) {
            d.dispose();
        } else if (cancellationToken) {
            if (cancellationToken.isCancellationRequested) {
                d.dispose();
                pending.reject(new CancellationError());
            } else {
                cancellationListener = cancellationToken.onCancellationRequested(() => {
                    d.dispose();
                    cancellationListener?.dispose();
                    pending.reject(new CancellationError());
                });
            }
        }
    } catch (error) {
        pending.reject(error);
    }
    return pending.promise;
}

export function derivedWithCancellationToken<T>(
    computeFn: (reader: IReader, cancellationToken: CancellationToken) => T
): IObservable<T>;
export function derivedWithCancellationToken<T>(
    owner: object,
    computeFn: (reader: IReader, cancellationToken: CancellationToken) => T
): IObservable<T>;
export function derivedWithCancellationToken<T>(
    ...args:
        | [computeFn: (reader: IReader, cancellationToken: CancellationToken) => T]
        | [owner: object, computeFn: (reader: IReader, cancellationToken: CancellationToken) => T]
): IObservable<T> {
    const owner = args.length === 1 ? undefined : args[0];
    const computeFn = args.length === 1 ? args[0] : args[1];

    let cancellationTokenSource: CancellationTokenSource | undefined = undefined;
    return new Derived(
        new DebugNameData(owner, undefined, computeFn),
        (r) => {
            if (cancellationTokenSource) {
                cancellationTokenSource.dispose(true);
            }
            cancellationTokenSource = new CancellationTokenSource();
            return computeFn(r, cancellationTokenSource.token);
        },
        undefined,
        () => cancellationTokenSource?.dispose(),
        strictEquals,
        DebugLocation.ofCaller()
    );
}
