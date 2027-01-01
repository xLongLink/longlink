/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IObservable } from '@/vs/base/common/observableInternal/base.js';
import { DebugLocation } from '@/vs/base/common/observableInternal/debugLocation.js';
import { AutorunObserver } from '@/vs/base/common/observableInternal/reactions/autorunImpl.js';
import { TransactionImpl } from '@/vs/base/common/observableInternal/transaction.js';

export type LoggedAutorun = Pick<AutorunObserver<never>, 'debugName' | '_debugNameData' | '_runFn'>;
let globalObservableLogger: IObservableLogger | undefined;

export function addLogger(logger: IObservableLogger): void {
    if (!globalObservableLogger) {
        globalObservableLogger = logger;
    } else if (globalObservableLogger instanceof ComposedLogger) {
        globalObservableLogger.loggers.push(logger);
    } else {
        globalObservableLogger = new ComposedLogger([globalObservableLogger, logger]);
    }
}

export function getLogger(): IObservableLogger | undefined {
    return globalObservableLogger;
}

let globalObservableLoggerFn: ((obs: IObservable<unknown>) => void) | undefined = undefined;
export function setLogObservableFn(fn: (obs: IObservable<unknown>) => void): void {
    globalObservableLoggerFn = fn;
}

export function logObservable(obs: IObservable<unknown>): void {
    if (globalObservableLoggerFn) {
        globalObservableLoggerFn(obs);
    }
}

export interface IChangeInformation {
    oldValue: unknown;
    newValue: unknown;
    change: unknown;
    didChange: boolean;
    hadValue: boolean;
}

export interface IObservableLogger {
    handleObservableCreated(observable: IObservable<unknown>, location: DebugLocation): void;
    handleOnListenerCountChanged(observable: IObservable<unknown>, newCount: number): void;

    handleObservableUpdated(observable: IObservable<unknown>, info: IChangeInformation): void;

    handleAutorunCreated(autorun: LoggedAutorun, location: DebugLocation): void;
    handleAutorunDisposed(autorun: LoggedAutorun): void;
    handleAutorunDependencyChanged(autorun: LoggedAutorun, observable: IObservable<unknown>, change: unknown): void;
    handleAutorunStarted(autorun: LoggedAutorun): void;
    handleAutorunFinished(autorun: LoggedAutorun): void;

    handleDerivedDependencyChanged(
        derived: IObservable<unknown>,
        observable: IObservable<unknown>,
        change: unknown
    ): void;
    handleDerivedCleared(observable: IObservable<unknown>): void;

    handleBeginTransaction(transaction: TransactionImpl): void;
    handleEndTransaction(transaction: TransactionImpl): void;
}

class ComposedLogger implements IObservableLogger {
    constructor(public readonly loggers: IObservableLogger[]) {}

    handleObservableCreated(observable: IObservable<unknown>, location: DebugLocation): void {
        for (const logger of this.loggers) {
            logger.handleObservableCreated(observable, location);
        }
    }
    handleOnListenerCountChanged(observable: IObservable<unknown>, newCount: number): void {
        for (const logger of this.loggers) {
            logger.handleOnListenerCountChanged(observable, newCount);
        }
    }
    handleObservableUpdated(observable: IObservable<unknown>, info: IChangeInformation): void {
        for (const logger of this.loggers) {
            logger.handleObservableUpdated(observable, info);
        }
    }
    handleAutorunCreated(autorun: LoggedAutorun, location: DebugLocation): void {
        for (const logger of this.loggers) {
            logger.handleAutorunCreated(autorun, location);
        }
    }
    handleAutorunDisposed(autorun: LoggedAutorun): void {
        for (const logger of this.loggers) {
            logger.handleAutorunDisposed(autorun);
        }
    }
    handleAutorunDependencyChanged(autorun: LoggedAutorun, observable: IObservable<unknown>, change: unknown): void {
        for (const logger of this.loggers) {
            logger.handleAutorunDependencyChanged(autorun, observable, change);
        }
    }
    handleAutorunStarted(autorun: LoggedAutorun): void {
        for (const logger of this.loggers) {
            logger.handleAutorunStarted(autorun);
        }
    }
    handleAutorunFinished(autorun: LoggedAutorun): void {
        for (const logger of this.loggers) {
            logger.handleAutorunFinished(autorun);
        }
    }
    handleDerivedDependencyChanged(
        derived: IObservable<unknown>,
        observable: IObservable<unknown>,
        change: unknown
    ): void {
        for (const logger of this.loggers) {
            logger.handleDerivedDependencyChanged(derived, observable, change);
        }
    }
    handleDerivedCleared(observable: IObservable<unknown>): void {
        for (const logger of this.loggers) {
            logger.handleDerivedCleared(observable);
        }
    }
    handleBeginTransaction(transaction: TransactionImpl): void {
        for (const logger of this.loggers) {
            logger.handleBeginTransaction(transaction);
        }
    }
    handleEndTransaction(transaction: TransactionImpl): void {
        for (const logger of this.loggers) {
            logger.handleEndTransaction(transaction);
        }
    }
}
