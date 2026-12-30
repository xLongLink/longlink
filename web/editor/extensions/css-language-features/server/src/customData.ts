/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ICSSDataProvider, newCSSDataProvider } from 'vscode-css-languageservice';

import { RequestService } from './requests.js';

export function fetchDataProviders(dataPaths: string[], requestService: RequestService): Promise<ICSSDataProvider[]> {
    const providers = dataPaths.map(async (p) => {
        try {
            const content = await requestService.getContent(p);
            return parseCSSData(content);
        } catch {
            return newCSSDataProvider({ version: 1 });
        }
    });

    return Promise.all(providers);
}

function entries(value: unknown): { name: string }[] {
    return Array.isArray(value)
        ? value.filter(
              (item: unknown): item is { name: string } =>
                  typeof item === 'object' && item !== null && 'name' in item && typeof item.name === 'string'
          )
        : [];
}

function parseCSSData(source: string): ICSSDataProvider {
    const data: unknown = JSON.parse(source);
    if (!data || typeof data !== 'object') {
        return newCSSDataProvider({ version: 1 });
    }
    return newCSSDataProvider({
        version: 'version' in data && data.version === 1.1 ? 1.1 : 1,
        properties: entries('properties' in data && data.properties),
        atDirectives: entries('atDirectives' in data && data.atDirectives),
        pseudoClasses: entries('pseudoClasses' in data && data.pseudoClasses),
        pseudoElements: entries('pseudoElements' in data && data.pseudoElements)
    });
}
