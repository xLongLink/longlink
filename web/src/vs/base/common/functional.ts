/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Given a function, returns a function that is only calling that function once.
 */
export function createSingleCallFunction<A extends unknown[], R>(
    this: unknown,
    fn: (...args: A) => R,
    fnDidRunCallback?: () => void
): (...args: A) => R;
export function createSingleCallFunction(
    this: unknown,
    fn: { apply(thisArg: unknown, args: unknown[]): unknown },
    fnDidRunCallback?: () => void
): (...args: unknown[]) => unknown;
export function createSingleCallFunction(
    this: unknown,
    fn: { apply(thisArg: unknown, args: unknown[]): unknown },
    fnDidRunCallback?: () => void
): (...args: unknown[]) => unknown {
    let didCall = false;
    let result: unknown;

    return (...args) => {
        if (didCall) {
            return result;
        }

        didCall = true;
        try {
            result = fn.apply(this, args);
            return result;
        } finally {
            fnDidRunCallback?.();
        }
    };
}
