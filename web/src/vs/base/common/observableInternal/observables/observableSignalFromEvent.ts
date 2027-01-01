/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IObservable } from '@/vs/base/common/observableInternal/base.js';
import { Event, IDisposable } from '@/vs/base/common/observableInternal/commonFacade/deps.js';
import { DebugLocation } from '@/vs/base/common/observableInternal/debugLocation.js';
import { DebugNameData, DebugOwner } from '@/vs/base/common/observableInternal/debugName.js';
import { transaction } from '@/vs/base/common/observableInternal/transaction.js';
import { BaseObservable } from '@/vs/base/common/observableInternal/observables/baseObservable.js';

export function observableSignalFromEvent(
    owner: DebugOwner | string,
    event: Event<unknown>,
    debugLocation = DebugLocation.ofCaller()
): IObservable<void> {
    return new FromEventObservableSignal(
        typeof owner === 'string' ? owner : new DebugNameData(owner, undefined, undefined),
        event,
        debugLocation
    );
}

class FromEventObservableSignal extends BaseObservable<void> {
    private subscription: IDisposable | undefined;

    public readonly debugName: string;
    constructor(
        debugNameDataOrName: DebugNameData | string,
        private readonly event: Event<unknown>,
        debugLocation: DebugLocation
    ) {
        super(debugLocation);
        this.debugName =
            typeof debugNameDataOrName === 'string'
                ? debugNameDataOrName
                : (debugNameDataOrName.getDebugName(this) ?? 'Observable Signal From Event');
    }

    protected override onFirstObserverAdded(): void {
        this.subscription = this.event(this.handleEvent);
    }

    private readonly handleEvent = () => {
        transaction(
            (tx) => {
                for (const o of this._observers) {
                    tx.updateObserver(o, this);
                    o.handleChange(this, undefined);
                }
            },
            () => this.debugName
        );
    };

    protected override onLastObserverRemoved(): void {
        this.subscription!.dispose();
        this.subscription = undefined;
    }

    public override get(): void {
        // NO OP
    }
}
