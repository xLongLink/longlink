/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { FileAccess } from '@vswork/core/common/network.js';
import { URI } from '@vswork/core/common/uri.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import {
    clearConfiguredLanguageAssociations,
    registerConfiguredLanguageAssociation
} from '@vswork/editor/common/services/languagesAssociations.js';
import { LanguageService } from '@vswork/editor/common/services/languageService.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import {
    Extensions as ConfigurationExtensions,
    IConfigurationRegistry
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import { IEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { FILES_ASSOCIATIONS_CONFIG, IFilesConfiguration } from '@vswork/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { getTokenClassificationRegistry } from '@vswork/platform/theme/common/tokenClassificationRegistry.js';

import { IExtensionService } from '@/vs/workbench/services/extensions/common/extensions.js';
import { builtinLanguages } from '@/vs/workbench/services/language/common/builtinLanguages.js';

Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerDefaultConfigurations(
    builtinLanguages.flatMap(({ configurationDefaults }) =>
        configurationDefaults ? [{ overrides: configurationDefaults }] : []
    )
);

const tokenRegistry = getTokenClassificationRegistry();
for (const { semanticTokenScopes } of builtinLanguages) {
    for (const { language, scopes } of semanticTokenScopes ?? []) {
        for (const [key, values] of Object.entries(scopes)) {
            tokenRegistry.registerTokenStyleDefault(tokenRegistry.parseTokenSelector(key, language), {
                scopesToProbe: values.map((value) => value.split(' '))
            });
        }
    }
}

export class WorkbenchLanguageService extends LanguageService {
    private _configurationService: IConfigurationService;
    private _extensionService: IExtensionService;

    constructor(
        @IExtensionService extensionService: IExtensionService,
        @IConfigurationService configurationService: IConfigurationService,
        @IEnvironmentService environmentService: IEnvironmentService,
        @ILogService private readonly logService: ILogService
    ) {
        super(environmentService.verbose || environmentService.isExtensionDevelopment || !environmentService.isBuilt);
        this._configurationService = configurationService;
        this._extensionService = extensionService;

        const builtin = builtinLanguages.flatMap(({ folder, languages }) =>
            languages.map(({ configuration, ...language }) => ({
                ...language,
                configuration: configuration
                    ? URI.joinPath(FileAccess.asFileUri('vs/workbench/services/language/media'), folder, configuration)
                    : undefined
            }))
        );
        this._registry.setDynamicLanguages(builtin);
        this.updateMime();
        this._register(
            this._configurationService.onDidChangeConfiguration((e) => {
                if (e.affectsConfiguration(FILES_ASSOCIATIONS_CONFIG)) {
                    this.updateMime();
                }
            })
        );
        this._register(
            this.onDidRequestRichLanguageFeatures((languageId) => {
                // extension activation
                this._extensionService.activateByEvent(`onLanguage:${languageId}`)?.catch(onUnexpectedError);
                this._extensionService.activateByEvent(`onLanguage`)?.catch(onUnexpectedError);
            })
        );
    }

    private updateMime(): void {
        const configuration = this._configurationService.getValue<IFilesConfiguration>();

        // Clear user configured mime associations
        clearConfiguredLanguageAssociations();

        // Register based on settings
        if (configuration.files?.associations) {
            Object.keys(configuration.files.associations).forEach((pattern) => {
                const langId = configuration.files!.associations[pattern];
                if (typeof langId !== 'string') {
                    this.logService.warn(
                        `Ignoring configured 'files.associations' for '${pattern}' because its type is not a string but '${typeof langId}'`
                    );

                    return; // https://github.com/microsoft/vscode/issues/147284
                }

                const mimeType = this.getMimeType(langId) || `text/x-${langId}`;

                registerConfiguredLanguageAssociation({ id: langId, mime: mimeType, filepattern: pattern });
            });
        }

        this._onDidChange.fire();
    }
}

registerSingleton(ILanguageService, WorkbenchLanguageService, InstantiationType.Eager);
