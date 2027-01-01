/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { localize } from '@vswork/core/nls.js';
import { registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { IExtensionManifest } from '@vswork/platform/extensions/common/extensions.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@/vs/workbench/common/contributions.js';
import { IAuthenticationUsageService } from '@/vs/workbench/services/authentication/browser/authenticationUsageService.js';
import { IBrowserWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/browser/environmentService.js';
import {
    Extensions,
    IExtensionFeaturesRegistry,
    IExtensionFeatureTableRenderer,
    IRenderedData,
    IRowData,
    ITableData
} from '@/vs/workbench/services/extensionManagement/common/extensionFeatures.js';
import { ManageAccountPreferencesForExtensionAction } from '@/vs/workbench/contrib/authentication/browser/actions/manageAccountPreferencesForExtensionAction.js';
import { ManageAccountsAction } from '@/vs/workbench/contrib/authentication/browser/actions/manageAccountsAction.js';
import { RemoveDynamicAuthenticationProvidersAction } from '@/vs/workbench/contrib/authentication/browser/actions/manageDynamicAuthenticationProvidersAction.js';
import { ManageTrustedExtensionsForAccountAction } from '@/vs/workbench/contrib/authentication/browser/actions/manageTrustedExtensionsForAccountAction.js';
import { SignOutOfAccountAction } from '@/vs/workbench/contrib/authentication/browser/actions/signOutOfAccountAction.js';

const codeExchangeProxyCommand = CommandsRegistry.registerCommand(
    'workbench.getCodeExchangeProxyEndpoints',
    function (accessor, _) {
        const environmentService = accessor.get(IBrowserWorkbenchEnvironmentService);
        return environmentService.options?.codeExchangeProxyEndpoints;
    }
);

class AuthenticationDataRenderer extends Disposable implements IExtensionFeatureTableRenderer {
    readonly type = 'table';

    shouldRender(manifest: IExtensionManifest): boolean {
        return !!manifest.contributes?.authentication;
    }

    render(manifest: IExtensionManifest): IRenderedData<ITableData> {
        const authentication = manifest.contributes?.authentication || [];
        if (!authentication.length) {
            return { data: { headers: [], rows: [] }, dispose: () => {} };
        }

        const headers = [
            localize('authenticationlabel', 'Label'),
            localize('authenticationid', 'ID'),
            localize('authenticationAuthorizationServers', 'Authorization Servers')
        ];

        const rows: IRowData[][] = authentication
            .sort((a, b) => a.label.localeCompare(b.label))
            .map((auth) => {
                return [auth.label, auth.id, (auth.authorizationServerGlobs ?? []).join(',\n')];
            });

        return { data: { headers, rows }, dispose: () => {} };
    }
}

const extensionFeature = Registry.as<IExtensionFeaturesRegistry>(
    Extensions.ExtensionFeaturesRegistry
).registerExtensionFeature({
    id: 'authentication',
    label: localize('authentication', 'Authentication'),
    access: { canToggle: false },
    renderer: new SyncDescriptor(AuthenticationDataRenderer)
});

class AuthenticationContribution extends Disposable implements IWorkbenchContribution {
    static ID = 'workbench.contrib.authentication';

    constructor() {
        super();
        this._register(codeExchangeProxyCommand);
        this._register(extensionFeature);

        this._registerActions();
    }

    private _registerActions(): void {
        this._register(registerAction2(ManageAccountsAction));
        this._register(registerAction2(SignOutOfAccountAction));
        this._register(registerAction2(ManageTrustedExtensionsForAccountAction));
        this._register(registerAction2(ManageAccountPreferencesForExtensionAction));
        this._register(registerAction2(RemoveDynamicAuthenticationProvidersAction));
    }
}

class AuthenticationUsageContribution implements IWorkbenchContribution {
    static ID = 'workbench.contrib.authenticationUsage';

    constructor(
        @IAuthenticationUsageService
        private readonly _authenticationUsageService: IAuthenticationUsageService
    ) {
        this._initializeExtensionUsageCache()?.catch(onUnexpectedError);
    }

    private async _initializeExtensionUsageCache() {
        await this._authenticationUsageService.initializeExtensionUsageCache();
    }
}

registerWorkbenchContribution2(AuthenticationContribution.ID, AuthenticationContribution, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(
    AuthenticationUsageContribution.ID,
    AuthenticationUsageContribution,
    WorkbenchPhase.Eventually
);
