/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
}

export function getContributions(manifest: unknown, key: string) {
    if (!isRecord(manifest) || !isRecord(manifest.contributes)) {
        return [];
    }
    const entries: unknown = manifest.contributes[key];
    return Array.isArray(entries) ? entries.filter(isRecord) : [];
}
