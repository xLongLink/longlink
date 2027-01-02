/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function stringField(value: unknown, key: string): string | undefined {
    return isRecord(value) && typeof value[key] === 'string' ? value[key] : undefined;
}

export interface ViewPackageInfo {
    description: string;
    version?: string;
    time?: string;
    homepage?: string;
}

export function isValidNPMName(name: string): boolean {
    // following rules from https://github.com/npm/validate-npm-package-name,
    // leading slash added as additional security measure
    if (!name || name.length > 214 || !name.isWellFormed() || name.match(/^[-_.\s]/)) {
        return false;
    }
    const match = name.match(/^(?:@([^/~\s)('!*]+?)[/])?([^/~)('!*\s]+?)$/);
    if (match) {
        const scope = match[1];
        if (scope && encodeURIComponent(scope) !== scope) {
            return false;
        }
        const name = match[2];
        return encodeURIComponent(name) === name;
    }
    return false;
}

export function registryPackage(obj: unknown): ViewPackageInfo | undefined {
    if (!isRecord(obj)) return undefined;
    const version =
        stringField(obj['dist-tags'], 'latest') ||
        (isRecord(obj.versions) ? Object.keys(obj.versions).pop() : undefined);
    if (!version) return undefined;
    return {
        description: stringField(obj, 'description') ?? '',
        version,
        time: stringField(obj.time, version),
        homepage: stringField(obj, 'homepage')
    };
}
