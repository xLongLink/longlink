/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

declare module 'source-map/lib/base64-vlq.js' {
    export function decode(input: string, index: number, result: { value: number; rest: number }): void;
    export function encode(value: number): string;
}
