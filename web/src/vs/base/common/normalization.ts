/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LRUCache } from '@/vs/base/common/map.js';

/**
 * Attempts to normalize the string to Unicode base format (NFD -> remove accents -> lower case).
 * When original string contains accent characters directly, only lower casing will be performed.
 * This is done so as to keep the string length the same and not affect indices.
 *
 * @see https://stackoverflow.com/questions/990904/remove-accents-diacritics-in-a-string-in-javascript/37511463#37511463
 */
export const tryNormalizeToBase: (str: string) => string = (function () {
    const cache = new LRUCache<string, string>(10000); // bounded to 10000 elements
    const accentsRegex = /[\u0300-\u036f]/g;
    return function (str: string): string {
        const cached = cache.get(str);
        if (cached) {
            return cached;
        }

        const noAccents = str.normalize('NFD').replace(accentsRegex, '');
        const result = (noAccents.length === str.length ? noAccents : str).toLowerCase();
        cache.set(str, result);
        return result;
    };
})();
