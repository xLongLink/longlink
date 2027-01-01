/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

type Method<A extends unknown[]> = (this: object, ...args: A) => unknown;

function isMethod(value: unknown): value is Method<unknown[]> {
    return typeof value === 'function';
}

function createDecorator<A extends unknown[]>(wrap: (method: Method<A>, key: string) => Method<A>) {
    return (_target: object, key: string, descriptor: { value?: unknown; get?: Method<A> }) => {
        if (isMethod(descriptor.value)) {
            descriptor.value = wrap(descriptor.value, key);
        } else if (descriptor.get) {
            descriptor.get = wrap(descriptor.get, key);
        } else {
            throw new Error('not supported');
        }
    };
}

export const memoize = createDecorator<unknown[]>((fn, key) => {
    if (fn.length !== 0) {
        console.warn('Memoize should only be used in functions with zero parameters');
    }
    const memoizeKey = `$memoize$${key}`;
    return function (...args) {
        if (!Object.hasOwn(this, memoizeKey)) {
            Object.defineProperty(this, memoizeKey, { value: fn.apply(this, args) });
        }
        const cached: unknown = Reflect.get(this, memoizeKey);
        return cached;
    };
});

export interface IDebounceReducer<T, A extends unknown[] = [T]> {
    (previousValue: T, ...args: A): T;
}

type Reduction<T, A extends unknown[]> =
    | [reducer?: (previous: T | undefined, ...args: A) => T]
    | [reducer: IDebounceReducer<T, A> | undefined, initial: () => T];

function accumulator<T, A extends unknown[]>(options: Reduction<T, A>) {
    const results = new WeakMap<object, T | undefined>();
    return {
        add(target: object, args: A) {
            const previous = results.get(target);
            if (options.length === 2) {
                const value = previous || options[1]();
                results.set(target, options[0] ? options[0](value, ...args) : value);
            } else if (options[0]) {
                results.set(target, options[0](previous || undefined, ...args));
            }
        },
        run(target: object, fn: Method<A>) {
            Reflect.apply(fn, target, [results.get(target)]);
            results.set(target, options[1]?.());
        }
    };
}

export function debounce<T, A extends unknown[] = [T]>(delay: number, ...options: Reduction<T, A>) {
    return createDecorator<A>((fn) => {
        const timers = new WeakMap<object, ReturnType<typeof setTimeout>>();
        const results = accumulator(options);
        return function (...args) {
            clearTimeout(timers.get(this));
            results.add(this, args);
            timers.set(
                this,
                setTimeout(() => {
                    if (options[0]) {
                        results.run(this, fn);
                    } else {
                        fn.apply(this, args);
                    }
                }, delay)
            );
        };
    });
}

export function throttle<T, A extends unknown[] = [T]>(delay: number, ...options: Reduction<T, A>) {
    return createDecorator<A>((fn) => {
        const lastRun = new WeakMap<object, number>();
        const pending = new WeakSet<object>();
        const results = accumulator(options);
        return function (...args) {
            results.add(this, args);
            if (pending.has(this)) return;
            const run = () => {
                pending.delete(this);
                lastRun.set(this, Date.now());
                results.run(this, fn);
            };
            const nextTime = (lastRun.get(this) ?? -Number.MAX_VALUE) + delay;
            if (nextTime <= Date.now()) {
                run();
            } else {
                pending.add(this);
                setTimeout(run, nextTime - Date.now());
            }
        };
    });
}

export { cancelPreviousCalls } from '@/vs/base/common/decorators/cancelPreviousCalls.js';
