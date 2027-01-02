/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// This is a facade for the observable implementation. Only import from here!

export { observableValueOpts } from '@/base/common/observableInternal/observables/observableValueOpts.js';
export {
    autorun,
    autorunDelta,
    autorunHandleChanges,
    autorunOpts,
    autorunWithStore,
    autorunWithStoreHandleChanges,
    autorunIterableDelta,
    autorunPerKeyedItem,
    autorunSelfDisposable,
    registerAutorunSelfDisposable
} from '@/base/common/observableInternal/reactions/autorun.js';
export {
    type IObservable,
    type IObservableWithChange,
    type IObserver,
    type IReader,
    type ISettable,
    type IReaderWithStore,
    type ISettableObservable,
    type ITransaction
} from '@/base/common/observableInternal/base.js';
export { disposableObservableValue } from '@/base/common/observableInternal/observables/observableValue.js';
export {
    derived,
    derivedDisposable,
    derivedHandleChanges,
    derivedOpts,
    derivedWithSetter,
    derivedWithStore
} from '@/base/common/observableInternal/observables/derived.js';
export { type IDerivedReader } from '@/base/common/observableInternal/observables/derivedImpl.js';
export {
    ObservableLazy,
    ObservableLazyPromise,
    ObservablePromise,
    ObservableResolvedPromise,
    PromiseResult
} from '@/base/common/observableInternal/utils/promise.js';
export { derivedWithCancellationToken, waitForState } from '@/base/common/observableInternal/utils/utilsCancellation.js';
export {
    debouncedObservable,
    debouncedObservable2,
    derivedObservableWithCache,
    derivedObservableWithWritableCache,
    keepObserved,
    mapObservableArrayCached,
    observableFromPromise,
    recomputeInitiallyAndOnChange,
    signalFromObservable,
    throttledObservable,
    wasEventTriggeredRecently,
    isObservable
} from '@/base/common/observableInternal/utils/utils.js';
export { type DebugOwner } from '@/base/common/observableInternal/debugName.js';
export { type IChangeContext, type IChangeTracker, recordChanges, recordChangesLazy } from '@/base/common/observableInternal/changeTracker.js';
export { constObservable } from '@/base/common/observableInternal/observables/constObservable.js';
export { type IObservableSignal, observableSignal } from '@/base/common/observableInternal/observables/observableSignal.js';
export { observableFromEventOpts } from '@/base/common/observableInternal/observables/observableFromEvent.js';
export { observableSignalFromEvent } from '@/base/common/observableInternal/observables/observableSignalFromEvent.js';
export { asyncTransaction, globalTransaction, subtransaction, transaction, TransactionImpl } from '@/base/common/observableInternal/transaction.js';
export {
    observableFromValueWithChangeEvent,
    ValueWithChangeEventFromObservable
} from '@/base/common/observableInternal/utils/valueWithChangeEvent.js';
export {
    runOnChange,
    runOnChangeWithCancellationToken,
    runOnChangeWithStore,
    type RemoveUndefined
} from '@/base/common/observableInternal/utils/runOnChange.js';
export { derivedConstOnceDefined, latestChangedValue } from '@/base/common/observableInternal/experimental/utils.js';
export { observableFromEvent } from '@/base/common/observableInternal/observables/observableFromEvent.js';
export { observableValue } from '@/base/common/observableInternal/observables/observableValue.js';

export { ObservableSet } from '@/base/common/observableInternal/set.js';
export { ObservableMap } from '@/base/common/observableInternal/map.js';
export { DebugLocation } from '@/base/common/observableInternal/debugLocation.js';

import { env } from '@/base/common/process.js';
import { ConsoleObservableLogger, logObservableToConsole } from '@/base/common/observableInternal/logging/consoleObservableLogger.js';
import { DevToolsLogger } from '@/base/common/observableInternal/logging/debugger/devToolsLogger.js';
import { debugGetObservableGraph } from '@/base/common/observableInternal/logging/debugGetDependencyGraph.js';
import { addLogger, setLogObservableFn } from '@/base/common/observableInternal/logging/logging.js';
import { _setDebugGetObservableGraph } from '@/base/common/observableInternal/observables/baseObservable.js';

_setDebugGetObservableGraph(debugGetObservableGraph);
setLogObservableFn(logObservableToConsole);

// Remove "//" in the next line to enable logging
const enableLogging = false;

// || Boolean("true") // done "weirdly" so that a lint warning prevents you from pushing this
if (enableLogging) {
    addLogger(new ConsoleObservableLogger());
}

if (env && env.VSCODE_DEV_DEBUG_OBSERVABLES) {
    // To debug observables you also need the extension "ms-vscode.debug-value-editor"
    addLogger(DevToolsLogger.getInstance());
}
