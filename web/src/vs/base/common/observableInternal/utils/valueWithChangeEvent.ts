/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IObservable } from '@/vs/base/common/observableInternal/base.js';
import { Event, IValueWithChangeEvent } from '@/vs/base/common/observableInternal/commonFacade/deps.js';
import { DebugOwner } from '@/vs/base/common/observableInternal/debugName.js';
import { observableFromEvent } from '@/vs/base/common/observableInternal/observables/observableFromEvent.js';

export class ValueWithChangeEventFromObservable<T> implements IValueWithChangeEvent<T> {
    constructor(public readonly observable: IObservable<T>) {}

    get onDidChange(): Event<void> {
        return Event.fromObservableLight(this.observable);
    }

    get value(): T {
        return this.observable.get();
    }
}

export function observableFromValueWithChangeEvent<T>(
    owner: DebugOwner,
    value: IValueWithChangeEvent<T>
): IObservable<T> {
    if (isObservableWrapper(value)) {
        return value.observable;
    }
    return observableFromEvent(owner, value.onDidChange, () => value.value);
}

function isObservableWrapper<T>(value: IValueWithChangeEvent<T>): value is ValueWithChangeEventFromObservable<T> {
    return value instanceof ValueWithChangeEventFromObservable;
}
