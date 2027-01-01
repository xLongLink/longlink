/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { Categories } from '@vswork/platform/action/common/actionCommonCategories.js';
import { Action2, MenuId, MenuRegistry, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import {
    ConfigurationScope,
    Extensions as ConfigurationExtensions,
    IConfigurationRegistry
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';

import { workbenchConfigurationNodeBase } from '@/vs/workbench/common/configuration.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { ExternalUriResolverContribution } from '@/vs/workbench/contrib/url/browser/externalUriResolver.js';
import { manageTrustedDomainSettingsCommand } from '@/vs/workbench/contrib/url/browser/trustedDomains.js';
import { ITrustedDomainService, TrustedDomainService } from '@/vs/workbench/contrib/url/browser/trustedDomainService.js';
import { TrustedDomainsFileSystemProvider } from '@/vs/workbench/contrib/url/browser/trustedDomainsFileSystemProvider.js';
import { OpenerValidatorContributions } from '@/vs/workbench/contrib/url/browser/trustedDomainsValidator.js';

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
