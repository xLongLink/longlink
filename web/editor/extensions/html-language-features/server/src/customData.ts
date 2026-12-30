/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IHTMLDataProvider, newHTMLDataProvider } from 'vscode-html-languageservice';

import { CustomDataRequestService } from './htmlServer.js';

export function fetchHTMLDataProviders(
    dataPaths: string[],
    requestService: CustomDataRequestService
): Promise<IHTMLDataProvider[]> {
    const providers = dataPaths.map(async (p) => {
        try {
            const content = await requestService.getContent(p);
            return parseHTMLData(p, content);
        } catch {
            return newHTMLDataProvider(p, { version: 1 });
        }
    });

    return Promise.all(providers);
}

function parseHTMLData(id: string, source: string): IHTMLDataProvider {
    const rawData: unknown = JSON.parse(source);
    if (!rawData || typeof rawData !== 'object') {
        return newHTMLDataProvider(id, { version: 1 });
    }

    return newHTMLDataProvider(id, {
        version: 'version' in rawData && rawData.version === 1.1 ? 1.1 : 1,
        tags: 'tags' in rawData && Array.isArray(rawData.tags) ? rawData.tags : [],
        globalAttributes:
            'globalAttributes' in rawData && Array.isArray(rawData.globalAttributes) ? rawData.globalAttributes : [],
        valueSets: 'valueSets' in rawData && Array.isArray(rawData.valueSets) ? rawData.valueSets : []
    });
}
