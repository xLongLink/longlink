/* SPDX-License-Identifier: MIT */

export function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseObject(text: string): Record<string, unknown> {
    const value: unknown = JSON.parse(text);
    if (!isObject(value)) throw new TypeError('Expected a JSON object');
    return value;
}

export function isStringArray(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((item) => typeof item === 'string');
}
