/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * @deprecated
 *
 * This utility ensures that old JS code that uses functions for classes still works. Existing usages cannot be removed
 * but new ones must not be added
 */
export function es5ClassCompat<T extends { prototype: object }>(target: T): T {
    if (typeof target !== 'function') throw new TypeError('Expected a class');
    return Object.assign(target, {
        apply(...args: [] | [object, unknown[]?]): unknown {
            if (!args.length) return Reflect.construct(target, []);
            return Reflect.construct(target, args.length === 1 ? [] : args[1]!, args[0].constructor);
        },
        call(...args: [] | [object, ...unknown[]]): unknown {
            if (!args.length) return Reflect.construct(target, []);
            return Reflect.construct(target, args.slice(1), args[0]!.constructor);
        }
    });
}
