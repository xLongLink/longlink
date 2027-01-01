/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/


import { ILanguagePackItem, ILanguagePackService } from '@/vs/platform/languagePacks/common/languagePacks.js';

export class WebLanguagePacksService implements ILanguagePackService {
    declare readonly _serviceBrand: undefined;

    async getBuiltInExtensionTranslationsUri(): Promise<undefined> {
        return undefined;
    }

    async getAvailableLanguages(): Promise<ILanguagePackItem[]> {
        return [{ id: 'en', label: 'English' }];
    }

    // Web doesn't have a concept of language packs, so we just return an empty array
    getInstalledLanguages(): Promise<ILanguagePackItem[]> {
        return Promise.resolve([]);
    }
}
