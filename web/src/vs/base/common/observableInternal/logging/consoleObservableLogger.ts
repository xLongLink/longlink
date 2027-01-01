/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IObservable } from '@/vs/base/common/observableInternal/base.js';
import { getClassName } from '@/vs/base/common/observableInternal/debugName.js';
import { Derived } from '@/vs/base/common/observableInternal/observables/derivedImpl.js';
import { FromEventObservable } from '@/vs/base/common/observableInternal/observables/observableFromEvent.js';
import { TransactionImpl } from '@/vs/base/common/observableInternal/transaction.js';
import { addLogger, IChangeInformation, IObservableLogger, LoggedAutorun } from '@/vs/base/common/observableInternal/logging/logging.js';

let consoleObservableLogger: ConsoleObservableLogger | undefined;

export function logObservableToConsole(obs: IObservable<unknown>): void {
    if (!consoleObservableLogger) {
        consoleObservableLogger = new ConsoleObservableLogger();
        addLogger(consoleObservableLogger);
    }
    consoleObservableLogger.addFilteredObj(obs);
}

export class ConsoleObservableLogger implements IObservableLogger {
    private indentation = 0;

    private _filteredObjects: Set<unknown> | undefined;

    public addFilteredObj(obj: unknown): void {
        if (!this._filteredObjects) {
            this._filteredObjects = new Set();
        }
        this._filteredObjects.add(obj);
    }

    private _isIncluded(obj: unknown): boolean {
        return this._filteredObjects?.has(obj) ?? true;
    }

    private textToConsoleArgs(text: ConsoleText): unknown[] {
        return consoleTextToArgs([normalText(repeat('|  ', this.indentation)), text]);
    }

    private formatInfo(info: IChangeInformation): ConsoleText[] {
        if (!info.hadValue) {
            return [
                normalText(` `),
                styled(formatValue(info.newValue, 60), { color: 'green' }),
                normalText(` (initial)`)
            ];
        }
        return info.didChange
            ? [
                  normalText(` `),
                  styled(formatValue(info.oldValue, 70), { color: 'red', strikeThrough: true }),
                  normalText(` `),
                  styled(formatValue(info.newValue, 60), { color: 'green' })
              ]
            : [normalText(` (unchanged)`)];
    }

    handleObservableCreated(observable: IObservable<unknown>): void {
        if (observable instanceof Derived) {
            this.changedObservablesSets.set(observable, new Set());
        }
    }

    handleOnListenerCountChanged(_observable: IObservable<unknown>, _newCount: number): void {}

    handleObservableUpdated(observable: IObservable<unknown>, info: IChangeInformation): void {
        if (!this._isIncluded(observable)) {
            return;
        }
        if (observable instanceof Derived) {
            this._handleDerivedRecomputed(observable, info);
            return;
        }

        console.log(
            ...this.textToConsoleArgs([
                formatKind('observable value changed'),
                styled(observable.debugName, { color: 'BlueViolet' }),
                ...this.formatInfo(info)
            ])
        );
    }

    private readonly changedObservablesSets = new WeakMap<object, Set<IObservable<unknown>>>();

    formatChanges(changes: Set<IObservable<unknown>>): ConsoleText | undefined {
        if (changes.size === 0) {
            return undefined;
        }
        return styled(' (changed deps: ' + [...changes].map((o) => o.debugName).join(', ') + ')', { color: 'gray' });
    }

    handleDerivedDependencyChanged(
        derived: IObservable<unknown>,
        observable: IObservable<unknown>,
        _change: unknown
    ): void {
        if (!this._isIncluded(derived)) {
            return;
        }

        this.changedObservablesSets.get(derived)?.add(observable);
    }

    _handleDerivedRecomputed(derived: Derived<unknown, unknown, unknown>, info: IChangeInformation): void {
        if (!this._isIncluded(derived)) {
            return;
        }

        const changedObservables = this.changedObservablesSets.get(derived);
        if (!changedObservables) {
            return;
        }
        console.log(
            ...this.textToConsoleArgs([
                formatKind('derived recomputed'),
                styled(derived.debugName, { color: 'BlueViolet' }),
                ...this.formatInfo(info),
                this.formatChanges(changedObservables),
                { data: [{ fn: derived._debugNameData.referenceFn ?? derived._computeFn }] }
            ])
        );
        changedObservables.clear();
    }

    handleDerivedCleared(derived: IObservable<unknown>): void {
        if (!this._isIncluded(derived)) {
            return;
        }

        console.log(
            ...this.textToConsoleArgs([
                formatKind('derived cleared'),
                styled(derived.debugName, { color: 'BlueViolet' })
            ])
        );
    }

    handleFromEventObservableTriggered(
        observable: FromEventObservable<unknown, unknown>,
        info: IChangeInformation
    ): void {
        if (!this._isIncluded(observable)) {
            return;
        }

        console.log(
            ...this.textToConsoleArgs([
                formatKind('observable from event triggered'),
                styled(observable.debugName, { color: 'BlueViolet' }),
                ...this.formatInfo(info),
                { data: [{ fn: observable._getValue }] }
            ])
        );
    }

    handleAutorunCreated(autorun: LoggedAutorun): void {
        if (!this._isIncluded(autorun)) {
            return;
        }

        this.changedObservablesSets.set(autorun, new Set());
    }

    handleAutorunDisposed(_autorun: LoggedAutorun): void {}

    handleAutorunDependencyChanged(autorun: LoggedAutorun, observable: IObservable<unknown>, _change: unknown): void {
        if (!this._isIncluded(autorun)) {
            return;
        }

        this.changedObservablesSets.get(autorun)!.add(observable);
    }

    handleAutorunStarted(autorun: LoggedAutorun): void {
        const changedObservables = this.changedObservablesSets.get(autorun);
        if (!changedObservables) {
            return;
        }

        if (this._isIncluded(autorun)) {
            console.log(
                ...this.textToConsoleArgs([
                    formatKind('autorun'),
                    styled(autorun.debugName, { color: 'BlueViolet' }),
                    this.formatChanges(changedObservables),
                    { data: [{ fn: autorun._debugNameData.referenceFn ?? autorun._runFn }] }
                ])
            );
        }
        changedObservables.clear();
        this.indentation++;
    }

    handleAutorunFinished(_autorun: LoggedAutorun): void {
        this.indentation--;
    }

    handleBeginTransaction(transaction: TransactionImpl): void {
        let transactionName = transaction.getDebugName();
        if (transactionName === undefined) {
            transactionName = '';
        }
        if (this._isIncluded(transaction)) {
            console.log(
                ...this.textToConsoleArgs([
                    formatKind('transaction'),
                    styled(transactionName, { color: 'BlueViolet' }),
                    { data: [{ fn: transaction._fn }] }
                ])
            );
        }
        this.indentation++;
    }

    handleEndTransaction(): void {
        this.indentation--;
    }
}
type ConsoleText =
    (ConsoleText | undefined)[] | { text: string; style: string; data?: unknown[] } | { data: unknown[] };
function consoleTextToArgs(text: ConsoleText): unknown[] {
    const styles = new Array<unknown>();
    const data: unknown[] = [];
    let firstArg = '';

    function process(t: ConsoleText): void {
        if ('length' in t) {
            for (const item of t) {
                if (item) {
                    process(item);
                }
            }
        } else if ('text' in t) {
            firstArg += `%c${t.text}`;
            styles.push(t.style);
            if (t.data) {
                data.push(...t.data);
            }
        } else if ('data' in t) {
            data.push(...t.data);
        }
    }

    process(text);

    const result = [firstArg, ...styles];
    result.push(...data);
    return result;
}
function normalText(text: string): ConsoleText {
    return styled(text, { color: 'black' });
}
function formatKind(kind: string): ConsoleText {
    return styled(padStr(`${kind}: `, 10), { color: 'black', bold: true });
}
function styled(
    text: string,
    options: { color: string; strikeThrough?: boolean; bold?: boolean } = { color: 'black' }
): ConsoleText {
    function objToCss(styleObj: Record<string, string>): string {
        return Object.entries(styleObj).reduce((styleString, [propName, propValue]) => {
            return `${styleString}${propName}:${propValue};`;
        }, '');
    }

    const style: Record<string, string> = { color: options.color };
    if (options.strikeThrough) {
        style['text-decoration'] = 'line-through';
    }
    if (options.bold) {
        style['font-weight'] = 'bold';
    }

    return { text, style: objToCss(style) };
}

export function formatValue(value: unknown, availableLen: number): string {
    switch (typeof value) {
        case 'number':
            return String(value);
        case 'string':
            if (value.length + 2 <= availableLen) {
                return `"${value}"`;
            }
            return `"${value.substr(0, availableLen - 7)}"+...`;

        case 'boolean':
            return value ? 'true' : 'false';
        case 'undefined':
            return 'undefined';
        case 'object':
            if (value === null) {
                return 'null';
            }
            if (Array.isArray(value)) {
                return formatArray(value, availableLen);
            }
            try {
                return formatObject(value, availableLen);
            } catch {
                // Some objects, such as cross-origin windows, throw when inspected.
                return '[[Inaccessible Object]]';
            }
        case 'symbol':
            return value.toString();
        case 'function':
            return `[[Function${value.name ? ' ' + value.name : ''}]]`;
        default:
            return String(value);
    }
}

function formatArray(value: unknown[], availableLen: number): string {
    let result = '[ ';
    let first = true;
    for (const val of value) {
        if (!first) {
            result += ', ';
        }
        if (result.length - 5 > availableLen) {
            result += '...';
            break;
        }
        first = false;
        result += `${formatValue(val, availableLen - result.length)}`;
    }
    result += ' ]';
    return result;
}

function formatObject(value: object, availableLen: number): string {
    if (typeof value.toString === 'function' && value.toString !== Object.prototype.toString) {
        const val = value.toString.call(value);
        if (val.length <= availableLen) {
            return val;
        }
        return val.substring(0, availableLen - 3) + '...';
    }

    const className = getClassName(value);

    let result = className ? className + '(' : '{ ';
    let first = true;
    for (const [key, val] of Object.entries(value)) {
        if (!first) {
            result += ', ';
        }
        if (result.length - 5 > availableLen) {
            result += '...';
            break;
        }
        first = false;
        result += `${key}: ${formatValue(val, availableLen - result.length)}`;
    }
    result += className ? ')' : ' }';
    return result;
}

function repeat(str: string, count: number): string {
    let result = '';
    for (let i = 1; i <= count; i++) {
        result += str;
    }
    return result;
}

function padStr(str: string, length: number): string {
    while (str.length < length) {
        str += ' ';
    }
    return str;
}
