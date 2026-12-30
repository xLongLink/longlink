/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';

import { isRecord } from './objects';

export interface PackageInfo {
    name: string;
    version: string;
    aiKey: string;
}

export function getPackageVersion(manifest: unknown): string | undefined {
    return isRecord(manifest) && typeof manifest.version === 'string' ? manifest.version : undefined;
}

export function getPackageInfo(context: vscode.ExtensionContext): PackageInfo | null {
    const packageJSON: unknown = context.extension.packageJSON;
    if (isRecord(packageJSON)) {
        const { name, aiKey } = packageJSON;
        return {
            name: typeof name === 'string' ? name : '',
            version: getPackageVersion(packageJSON) ?? '',
            aiKey: typeof aiKey === 'string' ? aiKey : ''
        };
    }
    return null;
}
