/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ISettableObservable } from '@/vs/base/common/observableInternal/base.js';
import { EqualityComparer, strictEquals } from '@/vs/base/common/observableInternal/commonFacade/deps.js';
import { DebugLocation } from '@/vs/base/common/observableInternal/debugLocation.js';
import { DebugNameData, IDebugNameData } from '@/vs/base/common/observableInternal/debugName.js';
import { LazyObservableValue } from '@/vs/base/common/observableInternal/observables/lazyObservableValue.js';
import { ObservableValue } from '@/vs/base/common/observableInternal/observables/observableValue.js';

export function observableValueOpts<T, TChange = void>(
    options: IDebugNameData & { equalsFn?: EqualityComparer<T>; lazy?: boolean },
    initialValue: T,
    debugLocation = DebugLocation.ofCaller()
): ISettableObservable<T, TChange> {
    if (options.lazy) {
        return new LazyObservableValue(
            new DebugNameData(options.owner, options.debugName, undefined),
            initialValue,
            options.equalsFn ?? strictEquals,
            debugLocation
        );
    }
    return new ObservableValue(
        new DebugNameData(options.owner, options.debugName, undefined),
        initialValue,
        options.equalsFn ?? strictEquals,
        debugLocation
    );
}
