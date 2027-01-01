/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IObservableWithChange, IReader } from '@/vs/base/common/observableInternal/base.js';
import { BugIndicatingError } from '@/vs/base/common/observableInternal/commonFacade/deps.js';

export interface IChangeTracker<TChangeSummary> {
    createChangeSummary(previousChangeSummary: TChangeSummary | undefined): TChangeSummary;
    handleChange(ctx: IChangeContext, change: TChangeSummary): boolean;
    beforeUpdate?(reader: IReader, change: TChangeSummary): void;
}

export interface IChangeContext {
    readonly changedObservable: IObservableWithChange<unknown, unknown>;
    readonly change: unknown;

    /**
     * Returns if the given observable caused the change.
     */
    didChange<T, TChange>(observable: IObservableWithChange<T, TChange>): this is { change: TChange };
}

export function createChangeContext<T, C>(changedObservable: IObservableWithChange<T, C>, change: C): IChangeContext {
    return {
        changedObservable,
        change,
        didChange<U, D>(observable: IObservableWithChange<U, D>): this is { change: D } {
            return Object.is(changedObservable, observable);
        }
    };
}

type Observables = Record<string, IObservableWithChange<unknown, unknown>>;
type ChangeSummary<TObs extends Observables> = { [K in keyof TObs]: ReturnType<TObs[K]['get']> } & {
    changes: readonly { [K in keyof TObs]: { key: K; change: TObs[K]['TChange'] } }[keyof TObs][];
};

/** Records changes and current values. The key "changes" is reserved. */
export function recordChanges<TObs extends Observables>(obs: TObs): IChangeTracker<ChangeSummary<TObs>> {
    return recordChangesLazy(() => obs);
}

/** Resolves the observables on first use. The key "changes" is reserved. */
export function recordChangesLazy<TObs extends Observables>(getObs: () => TObs): IChangeTracker<ChangeSummary<TObs>>;
export function recordChangesLazy(
    getObs: () => Observables
): IChangeTracker<Record<string, unknown> & { changes: { key: string; change: unknown }[] }> {
    let obs: Observables | undefined;
    return {
        createChangeSummary: () => ({ changes: [] }),
        handleChange(ctx, summary) {
            obs ??= getObs();
            for (const key in obs) {
                if (ctx.didChange(obs[key])) {
                    summary.changes.push({ key, change: ctx.change });
                }
            }
            return true;
        },
        beforeUpdate(reader, summary) {
            obs ??= getObs();
            for (const key in obs) {
                if (key === 'changes') {
                    throw new BugIndicatingError('property name "changes" is reserved for change tracking');
                }
                summary[key] = obs[key].read(reader);
            }
        }
    };
}
