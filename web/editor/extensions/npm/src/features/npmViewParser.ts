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
    installedVersion?: string;
}

export interface NpmViewRecord {
    description?: string;
    version?: string;
    homepage?: string;
    time?: { [version: string]: string };
    'dist-tags.latest'?: string;
}

/**
 * Parses the output of `npm view --json`. npm 12+ always returns an array `[{...}]`,
 * even for a single package, while older versions return the object directly.
 */
export function parseNpmViewOutput(stdout: string): ViewPackageInfo | undefined {
    try {
        const parsed: unknown = JSON.parse(stdout);
        const content: unknown = Array.isArray(parsed) ? parsed[0] : parsed;
        if (!isRecord(content)) return undefined;
        const version = stringField(content, 'dist-tags.latest') || stringField(content, 'version');
        return {
            description: stringField(content, 'description') ?? '',
            version,
            time: version ? stringField(content.time, version) : undefined,
            homepage: stringField(content, 'homepage')
        };
    } catch {
        return undefined;
    }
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
