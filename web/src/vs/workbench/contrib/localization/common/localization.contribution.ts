/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@vswork/core/common/lifecycle.js';
import { localize } from '@vswork/core/nls.js';
import { registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { IExtensionManifest } from '@vswork/platform/extensions/common/extensions.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { IWorkbenchContribution } from '@/vs/workbench/common/contributions.js';
import {
    Extensions,
    IExtensionFeaturesRegistry,
    IExtensionFeatureTableRenderer,
    IRenderedData,
    IRowData,
    ITableData
} from '@/vs/workbench/services/extensionManagement/common/extensionFeatures.js';
import { ExtensionsRegistry } from '@/vs/workbench/services/extensions/common/extensionsRegistry.js';
import { ClearDisplayLanguageAction, ConfigureDisplayLanguageAction } from '@/vs/workbench/contrib/localization/common/localizationsActions.js';

export class BaseLocalizationWorkbenchContribution extends Disposable implements IWorkbenchContribution {
    constructor() {
        super();

        // Register action to configure locale and related settings
        registerAction2(ConfigureDisplayLanguageAction);
        registerAction2(ClearDisplayLanguageAction);

        ExtensionsRegistry.registerExtensionPoint({
            extensionPoint: 'localizations',
            defaultExtensionKind: ['ui', 'workspace'],
            jsonSchema: {
                description: localize(
                    'vscode.extension.contributes.localizations',
                    'Contributes localizations to the editor'
                ),
                type: 'array',
                default: [],
                items: {
                    type: 'object',
                    required: ['languageId', 'translations'],
                    properties: {
                        languageId: {
                            description: localize(
                                'vscode.extension.contributes.localizations.languageId',
                                'Id of the language into which the display strings are translated.'
                            ),
                            type: 'string'
                        },
                        languageName: {
                            description: localize(
                                'vscode.extension.contributes.localizations.languageName',
                                'Name of the language in English.'
                            ),
                            type: 'string'
                        },
                        localizedLanguageName: {
                            description: localize(
                                'vscode.extension.contributes.localizations.languageNameLocalized',
                                'Name of the language in contributed language.'
                            ),
                            type: 'string'
                        },
                        translations: {
                            description: localize(
                                'vscode.extension.contributes.localizations.translations',
                                'List of translations associated to the language.'
                            ),
                            type: 'array',
                            default: [{ id: 'vscode', path: '' }],
                            items: {
                                type: 'object',
                                required: ['id', 'path'],
                                properties: {
                                    id: {
                                        type: 'string',
                                        description: localize(
                                            'vscode.extension.contributes.localizations.translations.id',
                                            'Id of VS Code or Extension for which this translation is contributed to. Id of VS Code is always `vscode` and of extension should be in format `publisherId.extensionName`.'
                                        ),
                                        pattern: '^((vscode)|([a-z0-9A-Z][a-z0-9A-Z-]*)\\.([a-z0-9A-Z][a-z0-9A-Z-]*))$',
                                        patternErrorMessage: localize(
                                            'vscode.extension.contributes.localizations.translations.id.pattern',
                                            'Id should be `vscode` or in format `publisherId.extensionName` for translating VS code or an extension respectively.'
                                        )
                                    },
                                    path: {
                                        type: 'string',
                                        description: localize(
                                            'vscode.extension.contributes.localizations.translations.path',
                                            'A relative path to a file containing translations for the language.'
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        });
    }
}

class LocalizationsDataRenderer extends Disposable implements IExtensionFeatureTableRenderer {
    readonly type = 'table';

    shouldRender(manifest: IExtensionManifest): boolean {
        return !!manifest.contributes?.localizations;
    }

    render(manifest: IExtensionManifest): IRenderedData<ITableData> {
        const localizations = manifest.contributes?.localizations || [];
        if (!localizations.length) {
            return { data: { headers: [], rows: [] }, dispose: () => {} };
        }

        const headers = [
            localize('language id', 'Language ID'),
            localize('localizations language name', 'Language Name'),
            localize('localizations localized language name', 'Language Name (Localized)')
        ];

        const rows: IRowData[][] = localizations
            .sort((a, b) => a.languageId.localeCompare(b.languageId))
            .map((localization) => {
                return [
                    localization.languageId,
                    localization.languageName ?? '',
                    localization.localizedLanguageName ?? ''
                ];
            });

        return { data: { headers, rows }, dispose: () => {} };
    }
}

Registry.as<IExtensionFeaturesRegistry>(Extensions.ExtensionFeaturesRegistry).registerExtensionFeature({
    id: 'localizations',
    label: localize('localizations', 'Language Packs'),
    access: { canToggle: false },
    renderer: new SyncDescriptor(LocalizationsDataRenderer)
});
