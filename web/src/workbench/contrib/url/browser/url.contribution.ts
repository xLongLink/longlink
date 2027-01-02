/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@/base/common/errors.js';
import { localize, localize2 } from '@/nls.js';
import { Categories } from '@/platform/action/common/actionCommonCategories.js';
import { Action2, MenuId, MenuRegistry, registerAction2 } from '@/platform/actions/common/actions.js';
import { CommandsRegistry } from '@/platform/commands/common/commands.js';
import {
    ConfigurationScope,
    Extensions as ConfigurationExtensions,
    IConfigurationRegistry
} from '@/platform/configuration/common/configurationRegistry.js';
import { InstantiationType, registerSingleton } from '@/platform/instantiation/common/extensions.js';
import { ServicesAccessor } from '@/platform/instantiation/common/instantiation.js';
import { IOpenerService } from '@/platform/opener/common/opener.js';
import { IQuickInputService } from '@/platform/quickinput/common/quickInput.js';
import { Registry } from '@/platform/registry/common/platform.js';
import { IStorageService, StorageScope, StorageTarget } from '@/platform/storage/common/storage.js';

import { workbenchConfigurationNodeBase } from '@/workbench/common/configuration.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '@/workbench/common/contributions.js';
import { ExternalUriResolverContribution } from '@/workbench/contrib/url/browser/externalUriResolver.js';
import { manageTrustedDomainSettingsCommand } from '@/workbench/contrib/url/browser/trustedDomains.js';
import { ITrustedDomainService, TrustedDomainService } from '@/workbench/contrib/url/browser/trustedDomainService.js';
import { TrustedDomainsFileSystemProvider } from '@/workbench/contrib/url/browser/trustedDomainsFileSystemProvider.js';
import { OpenerValidatorContributions } from '@/workbench/contrib/url/browser/trustedDomainsValidator.js';

class OpenUrlAction extends Action2 {
    static readonly STORAGE_KEY = 'workbench.action.url.openUrl.lastInput';

    constructor() {
        super({
            id: 'workbench.action.url.openUrl',
            title: localize2('openUrl', 'Open URL'),
            category: Categories.Developer,
            f1: true
        });
    }

    async run(accessor: ServicesAccessor): Promise<void> {
        const quickInputService = accessor.get(IQuickInputService);
        const openerService = accessor.get(IOpenerService);
        const storageService = accessor.get(IStorageService);

        const value = storageService.get(OpenUrlAction.STORAGE_KEY, StorageScope.WORKSPACE, '');

        return quickInputService.input({ prompt: localize('urlToOpen', 'URL to open'), value }).then((input) => {
            if (input) {
                openerService.open(input, { allowContributedOpeners: true })?.catch(onUnexpectedError);
                storageService.store(OpenUrlAction.STORAGE_KEY, input, StorageScope.WORKSPACE, StorageTarget.MACHINE);
            }
        });
    }
}

registerAction2(OpenUrlAction);

/**
 * Trusted Domains Contribution
 */

CommandsRegistry.registerCommand(manageTrustedDomainSettingsCommand);
MenuRegistry.appendMenuItem(MenuId.CommandPalette, {
    command: {
        id: manageTrustedDomainSettingsCommand.id,
        title: manageTrustedDomainSettingsCommand.description.description
    }
});

registerWorkbenchContribution2(
    OpenerValidatorContributions.ID,
    OpenerValidatorContributions,
    WorkbenchPhase.AfterRestored
);
registerWorkbenchContribution2(
    TrustedDomainsFileSystemProvider.ID,
    TrustedDomainsFileSystemProvider,
    WorkbenchPhase.BlockRestore // registration only
);
registerWorkbenchContribution2(
    ExternalUriResolverContribution.ID,
    ExternalUriResolverContribution,
    WorkbenchPhase.BlockRestore // registration only
);

const configurationRegistry = Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration);
configurationRegistry.registerConfiguration({
    ...workbenchConfigurationNodeBase,
    properties: {
        'workbench.trustedDomains.promptInTrustedWorkspace': {
            scope: ConfigurationScope.APPLICATION,
            type: 'boolean',
            default: false,
            description: localize(
                'workbench.trustedDomains.promptInTrustedWorkspace',
                'When enabled, trusted domain prompts will appear when opening links in trusted workspaces.'
            )
        }
    }
});

registerSingleton(ITrustedDomainService, TrustedDomainService, InstantiationType.Delayed);
