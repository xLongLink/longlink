/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Typings for the https://wicg.github.io/file-system-access
 *
 * Use `supported(window)` to find out if the browser supports this kind of API.
 */
export const WebFileSystemAccess = {
    supported(obj: typeof globalThis): boolean {
        return 'showDirectoryPicker' in obj && typeof obj.showDirectoryPicker === 'function';
    }
};
