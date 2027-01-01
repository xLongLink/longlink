/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize, localize2 } from '@vswork/core/nls.js';
import { Action2, MenuId } from '@vswork/platform/actions/common/actions.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILanguagePackService } from '@vswork/platform/languagePacks/common/languagePacks.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';

import { ILocaleService } from '@/vs/workbench/services/localization/common/locale.js';

export class ConfigureDisplayLanguageAction extends Action2 {
    public static readonly ID = 'workbench.action.configureLocale';

    constructor() {
        super({
            id: ConfigureDisplayLanguageAction.ID,
            title: localize2('configureLocale', 'Configure Display Language'),
            menu: { id: MenuId.CommandPalette },
            metadata: {
                description: localize2(
                    'configureLocaleDescription',
                    'Changes the locale of VS Code based on installed language packs. Common languages include French, Chinese, Spanish, Japanese, German, Korean, and more.'
                )
            }
        });
    }

    public async run(accessor: ServicesAccessor): Promise<void> {
        const languagePackService: ILanguagePackService = accessor.get(ILanguagePackService);
        const quickInputService: IQuickInputService = accessor.get(IQuickInputService);
        const localeService: ILocaleService = accessor.get(ILocaleService);

        const language = await quickInputService.pick(await languagePackService.getInstalledLanguages(), {
            matchOnDescription: true,
            placeHolder: localize('chooseLocale', 'Select Display Language')
        });
        if (language) {
            await localeService.setLocale(language);
        }
    }
}

export class ClearDisplayLanguageAction extends Action2 {
    public static readonly ID = 'workbench.action.clearLocalePreference';
    public static readonly LABEL = localize2('clearDisplayLanguage', 'Clear Display Language Preference');

    constructor() {
        super({
            id: ClearDisplayLanguageAction.ID,
            title: ClearDisplayLanguageAction.LABEL,
            menu: { id: MenuId.CommandPalette }
        });
    }

    public async run(accessor: ServicesAccessor): Promise<void> {
        const localeService: ILocaleService = accessor.get(ILocaleService);
        await localeService.clearLocalePreference();
    }
}
