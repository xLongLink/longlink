/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getData } from './settings';

function isStringMap(value: Record<string, unknown>): value is Record<string, string> {
    return Object.values(value).every((entry) => typeof entry === 'string');
}

export function getStrings(): Record<string, string> {
    const strings = getData('data-strings');
    if (!isStringMap(strings)) {
        throw new Error('Could not load strings');
    }
    return strings;
}
