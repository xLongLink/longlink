/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isObject, isTypedArray, isUndefinedOrNull } from '@/vs/base/common/types.js';

export function deepClone<T>(obj: T): T;
export function deepClone(obj: unknown): unknown {
    if (!obj || typeof obj !== 'object') {
        return obj;
    }
    if (obj instanceof RegExp) {
        return obj;
    }
    const result = Array.isArray(obj) ? [] : {};
    for (const [key, value] of Object.entries(obj)) {
        Reflect.set(result, key, deepClone(value));
    }
    return result;
}

export function deepFreeze<T>(obj: T): T {
    if (!obj || typeof obj !== 'object') {
        return obj;
    }
    const stack: (object | undefined)[] = [obj];
    for (let index = 0; index < stack.length; index++) {
        const obj = stack[index]!;
        stack[index] = undefined;
        Object.freeze(obj);
        for (const key in obj) {
            if (Object.hasOwn(obj, key)) {
                const prop: unknown = Reflect.get(obj, key);
                if (typeof prop === 'object' && prop !== null && !Object.isFrozen(prop) && !isTypedArray(prop)) {
                    stack.push(prop);
                }
            }
        }
    }
    return obj;
}

export function cloneAndChange<T>(obj: T, changer: (orig: unknown) => unknown): T {
    return _cloneAndChange(obj, changer, new Set()) as T;
}

function _cloneAndChange(obj: unknown, changer: (orig: unknown) => unknown, seen: Set<object>): unknown {
    if (isUndefinedOrNull(obj)) {
        return obj;
    }

    const changed = changer(obj);
    if (typeof changed !== 'undefined') {
        return changed;
    }

    if (Array.isArray(obj)) {
        const r1: unknown[] = [];
        for (const e of obj) {
            r1.push(_cloneAndChange(e, changer, seen));
        }
        return r1;
    }

    if (isObject(obj)) {
        if (seen.has(obj)) {
            throw new Error('Cannot clone recursive data-structure');
        }
        seen.add(obj);
        const r2: Record<string, unknown> = {};
        for (const i2 in obj) {
            if (Object.hasOwn(obj, i2)) {
                r2[i2] = _cloneAndChange(Reflect.get(obj, i2), changer, seen);
            }
        }
        seen.delete(obj);
        return r2;
    }

    return obj;
}

/**
 * Copies all properties of source into destination. The optional parameter "overwrite" allows to control
 * if existing properties on the destination should be overwritten or not. Defaults to true (overwrite).
 */
export function mixin<T, S>(
    destination: T,
    source: S,
    overwrite?: boolean
): T extends readonly unknown[] | Date | RegExp ? S : T extends object ? (S extends object ? T & S : T) : S;
export function mixin(destination: unknown, source: unknown, overwrite: boolean = true): unknown {
    if (!isDictionary(destination)) {
        return source;
    }

    if (isDictionary(source)) {
        for (const key of Object.keys(source)) {
            if (key === '__proto__') continue;
            if (Object.hasOwn(destination, key)) {
                if (!overwrite) continue;
                if (isObject(destination[key]) && isObject(source[key])) {
                    mixin(destination[key], source[key], overwrite);
                    continue;
                }
            }
            destination[key] = source[key];
        }
    }
    return destination;
}

export function equals(one: unknown, other: unknown): boolean {
    if (one === other) {
        return true;
    }
    if (one === null || one === undefined || other === null || other === undefined) {
        return false;
    }
    if (typeof one !== 'object' || typeof other !== 'object') {
        return false;
    }

    let i: number;
    let key: string;

    if (Array.isArray(one)) {
        if (!Array.isArray(other) || one.length !== other.length) {
            return false;
        }
        for (i = 0; i < one.length; i++) {
            if (!equals(one[i], other[i])) {
                return false;
            }
        }
    } else {
        if (Array.isArray(other)) {
            return false;
        }
        const oneKeys: string[] = [];

        for (key in one) {
            oneKeys.push(key);
        }
        oneKeys.sort();
        const otherKeys: string[] = [];
        for (key in other) {
            otherKeys.push(key);
        }
        otherKeys.sort();
        if (!equals(oneKeys, otherKeys)) {
            return false;
        }
        for (i = 0; i < oneKeys.length; i++) {
            if (!equals(Reflect.get(one, oneKeys[i]), Reflect.get(other, oneKeys[i]))) {
                return false;
            }
        }
    }
    return true;
}

/**
 * Calls `JSON.Stringify` with a replacer to break apart any circular references.
 * This prevents `JSON`.stringify` from throwing the exception
 *  "Uncaught TypeError: Converting circular structure to JSON"
 */
export function safeStringify(obj: unknown): string {
    // Track only current ancestors so shared sibling references are serialized in full.
    const ancestors: unknown[] = [];
    return JSON.stringify(obj, function (this: unknown, key: string, value: unknown) {
        if (typeof value === 'object' && value !== null) {
            // `this` is the object holding `key`, pop the subtrees that are already done
            while (ancestors.length > 0 && ancestors[ancestors.length - 1] !== this) {
                ancestors.pop();
            }
            if (ancestors.includes(value)) {
                return '[Circular]';
            }
            ancestors.push(value);
        }
        if (typeof value === 'bigint') {
            return `[BigInt ${value.toString()}]`;
        }
        return value;
    });
}

/**
 * Like `JSON.stringify`, but with deterministic ordering of object keys so that
 * structurally equal inputs always produce the same string. Useful for cache
 * keys derived from arbitrary object payloads.
 *
 * - Object keys are sorted at every level of nesting.
 * - Properties whose value is `undefined` are omitted (matching `JSON.stringify`).
 * - Circular references are replaced with the string `"[Circular]"` to avoid
 *   throwing.
 * - A top-level `undefined` returns the string `'undefined'`; any other
 *   stringification failure returns the empty string.
 */
export function stableStringify(value: unknown): string {
    if (value === undefined) {
        return 'undefined';
    }
    try {
        return _stableStringify(value, new Set());
    } catch {
        return '';
    }
}

function _stableStringify(value: unknown, seen: Set<object>): string {
    if (value === null || typeof value !== 'object') {
        return JSON.stringify(value) ?? 'null';
    }
    if (seen.has(value)) {
        return '"[Circular]"';
    }
    seen.add(value);

    let result: string;
    if (Array.isArray(value)) {
        result = '[' + value.map((v) => _stableStringify(v, seen)).join(',') + ']';
    } else {
        const keys = Object.keys(value).sort();
        const parts: string[] = [];
        for (const k of keys) {
            const v = (value as Record<string, unknown>)[k];
            if (v === undefined) {
                continue;
            }
            parts.push(JSON.stringify(k) + ':' + _stableStringify(v, seen));
        }
        result = '{' + parts.join(',') + '}';
    }

    // Track only ancestors so shared sibling references are serialized in full.
    seen.delete(value);
    return result;
}

type Dictionary = Record<string, unknown>;
function isDictionary(value: unknown): value is Dictionary {
    return isObject(value);
}
/**
 * Returns an object that has keys for each value that is different in the base object. Keys
 * that do not exist in the target but in the base object are not considered.
 *
 * Note: This is not a deep-diffing method, so the values are strictly taken into the resulting
 * object if they differ.
 *
 * @param base the object to diff against
 * @param obj the object to use for diffing
 */
export function distinct(base: object, target: object): Dictionary {
    const result: Dictionary = {};
    Object.setPrototypeOf(result, null);

    if (!base || !target) {
        return result;
    }

    const targetKeys = Object.keys(target);
    targetKeys.forEach((k) => {
        const baseValue: unknown = Reflect.get(base, k);
        const targetValue: unknown = Reflect.get(target, k);

        if (!equals(baseValue, targetValue)) {
            result[k] = targetValue;
        }
    });

    return result;
}

export function getCaseInsensitive(target: Dictionary, key: string): unknown {
    const lowercaseKey = key.toLowerCase();
    const equivalentKey = Object.keys(target).find((k) => k.toLowerCase() === lowercaseKey);
    return equivalentKey ? target[equivalentKey] : target[key];
}

export function filter<T extends object>(
    obj: T,
    predicate: (key: string, value: T[keyof T]) => boolean
): Record<string, T[keyof T]> {
    const result: Record<string, T[keyof T]> = {};
    Object.setPrototypeOf(result, null);
    for (const key of Object.keys(obj)) {
        const value = obj[key as keyof T];
        if (predicate(key, value)) {
            result[key] = value;
        }
    }
    return result;
}

export function mapValues<T extends NonNullable<unknown>, R>(
    obj: T,
    fn: (value: T[keyof T], key: string) => R
): { [K in keyof T]: R } {
    const result: { [key: string]: R } = {};
    for (const [key, value] of Object.entries(obj)) {
        result[key] = fn(<T[keyof T]>value, key);
    }
    return result as { [K in keyof T]: R };
}
