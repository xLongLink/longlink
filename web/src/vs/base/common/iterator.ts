/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isIterable } from '@/vs/base/common/types.js';

export const Iterable = (() => {
    function is<T = unknown>(thing: unknown): thing is Iterable<T> {
        return !!thing && typeof thing === 'object' && typeof (thing as Iterable<T>)[Symbol.iterator] === 'function';
    }

    const _empty: readonly never[] = Object.freeze([]);
    function empty<T = never>(): readonly T[] {
        return _empty;
    }

    function* single<T>(element: T): Iterable<T> {
        yield element;
    }

    function wrap<T>(iterableOrElement: Iterable<T> | T): Iterable<T> {
        if (is(iterableOrElement)) {
            return iterableOrElement;
        } else {
            return single(iterableOrElement);
        }
    }

    function from<T>(iterable: Iterable<T> | undefined | null): Iterable<T> {
        return iterable ?? (_empty as Iterable<T>);
    }

    function* reverse<T>(array: ReadonlyArray<T>): Iterable<T> {
        for (let i = array.length - 1; i >= 0; i--) {
            yield array[i];
        }
    }

    function isEmpty<T>(iterable: Iterable<T> | undefined | null): boolean {
        return !iterable || iterable[Symbol.iterator]().next().done === true;
    }

    function first<T>(iterable: Iterable<T>): T | undefined {
        const first = iterable[Symbol.iterator]().next();
        return first.done ? undefined : first.value;
    }

    function some<T>(iterable: Iterable<T>, predicate: (t: T, i: number) => unknown): boolean {
        let i = 0;
        for (const element of iterable) {
            if (predicate(element, i++)) {
                return true;
            }
        }
        return false;
    }

    function every<T>(iterable: Iterable<T>, predicate: (t: T, i: number) => unknown): boolean {
        let i = 0;
        for (const element of iterable) {
            if (!predicate(element, i++)) {
                return false;
            }
        }
        return true;
    }

    function find<T, R extends T>(iterable: Iterable<T>, predicate: (t: T) => t is R): R | undefined;
    function find<T>(iterable: Iterable<T>, predicate: (t: T) => boolean): T | undefined;
    function find<T>(iterable: Iterable<T>, predicate: (t: T) => boolean): T | undefined {
        for (const element of iterable) {
            if (predicate(element)) {
                return element;
            }
        }

        return undefined;
    }

    function filter<T, R extends T>(iterable: Iterable<T>, predicate: (t: T) => t is R): Iterable<R>;
    function filter<T>(iterable: Iterable<T>, predicate: (t: T) => boolean): Iterable<T>;
    function* filter<T>(iterable: Iterable<T>, predicate: (t: T) => boolean): Iterable<T> {
        for (const element of iterable) {
            if (predicate(element)) {
                yield element;
            }
        }
    }

    function* map<T, R>(iterable: Iterable<T>, fn: (t: T, index: number) => R): Iterable<R> {
        let index = 0;
        for (const element of iterable) {
            yield fn(element, index++);
        }
    }

    function* flatMap<T, R>(iterable: Iterable<T>, fn: (t: T, index: number) => Iterable<R>): Iterable<R> {
        let index = 0;
        for (const element of iterable) {
            yield* fn(element, index++);
        }
    }

    function* concat<T>(...iterables: (Iterable<T> | T)[]): Iterable<T> {
        for (const item of iterables) {
            if (isIterable(item)) {
                yield* item;
            } else {
                yield item;
            }
        }
    }

    function reduce<T, R>(
        iterable: Iterable<T>,
        reducer: (previousValue: R, currentValue: T) => R,
        initialValue: R
    ): R {
        let value = initialValue;
        for (const element of iterable) {
            value = reducer(value, element);
        }
        return value;
    }

    function length<T>(iterable: Iterable<T>): number {
        let count = 0;
        for (const _ of iterable) {
            count++;
        }
        return count;
    }

    /**
     * Returns an iterable slice of the array, with the same semantics as `array.slice()`.
     */
    function* slice<T>(arr: ReadonlyArray<T>, from: number, to = arr.length): Iterable<T> {
        if (from < -arr.length) {
            from = 0;
        }
        if (from < 0) {
            from += arr.length;
        }

        if (to < 0) {
            to += arr.length;
        } else if (to > arr.length) {
            to = arr.length;
        }

        for (; from < to; from++) {
            yield arr[from];
        }
    }

    /**
     * Consumes `atMost` elements from iterable and returns the consumed elements,
     * and an iterable for the rest of the elements.
     */
    function consume<T>(iterable: Iterable<T>, atMost: number = Number.POSITIVE_INFINITY): [T[], Iterable<T>] {
        const consumed: T[] = [];

        if (atMost === 0) {
            return [consumed, iterable];
        }

        const iterator = iterable[Symbol.iterator]();

        for (let i = 0; i < atMost; i++) {
            const next = iterator.next();

            if (next.done) {
                return [consumed, Iterable.empty()];
            }

            consumed.push(next.value);
        }

        return [
            consumed,
            {
                [Symbol.iterator]() {
                    return iterator;
                }
            }
        ];
    }

    async function asyncToArray<T>(iterable: AsyncIterable<T>): Promise<T[]> {
        const result: T[] = [];
        for await (const item of iterable) {
            result.push(item);
        }
        return result;
    }

    async function asyncToArrayFlat<T>(iterable: AsyncIterable<T[]>): Promise<T[]> {
        let result: T[] = [];
        for await (const item of iterable) {
            result = result.concat(item);
        }
        return result;
    }
    return {
        is,
        empty,
        single,
        wrap,
        from,
        reverse,
        isEmpty,
        first,
        some,
        every,
        find,
        filter,
        map,
        flatMap,
        concat,
        reduce,
        length,
        slice,
        consume,
        asyncToArray,
        asyncToArrayFlat
    } as const;
})();
