/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { styleText } from 'node:util';

export function style(format: Parameters<typeof styleText>[0], text: string): string {
    return process.env.FORCE_COLOR === '0' || !text ? text : styleText(format, text, { validateStream: false });
}

const color = !process.argv.includes('--no-color') && (process.argv.includes('--color') || Bun.enableANSIColors);

function timestamp() {
    const time = new Date().toTimeString().slice(0, 8);
    return `[${color ? style('gray', time) : time}]`;
}

export default function log(...args: unknown[]) {
    console.log(timestamp(), ...args);
}

log.warn = (...args: unknown[]) => console.warn(timestamp(), ...args);
