/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DeferredPromise } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { equals } from '@vswork/core/common/objects.js';
import { isWindows, OperatingSystem } from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import {
    ConfigurationTarget,
    IConfigurationService,
    IConfigurationValue,
    IInspectValue
} from '@vswork/platform/configuration/common/configuration.js';
import {
    ConfigurationScope,
    Extensions as ConfigurationExtensions,
    IConfigurationNode,
    IConfigurationRegistry
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { IUserDataProfile, IUserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfile.js';
import {
    IWorkspaceContextService,
    IWorkspaceFolder,
    WorkbenchState
} from '@vswork/platform/workspace/common/workspace.js';

import { IRemoteAgentService } from '@/vs/workbench/services/remote/common/remoteAgentService.js';
import { IWorkbenchContribution } from '@/vs/workbench/common/contributions.js';

export const applicationConfigurationNodeBase = Object.freeze<IConfigurationNode>({
    id: 'application',
    order: 100,
    title: localize('applicationConfigurationTitle', 'Application'),
    type: 'object'
});

export const workbenchConfigurationNodeBase = Object.freeze<IConfigurationNode>({
    id: 'workbench',
    order: 7,
    title: localize('workbenchConfigurationTitle', 'Workbench'),
    type: 'object'
});

export const securityConfigurationNodeBase = Object.freeze<IConfigurationNode>({
    id: 'security',
    scope: ConfigurationScope.APPLICATION,
    title: localize('securityConfigurationTitle', 'Security'),
    type: 'object',
    order: 7
});

export const problemsConfigurationNodeBase = Object.freeze<IConfigurationNode>({
    id: 'problems',
    title: localize('problemsConfigurationTitle', 'Problems'),
    type: 'object',
    order: 101
});

export const windowConfigurationNodeBase = Object.freeze<IConfigurationNode>({
    id: 'window',
    order: 8,
    title: localize('windowConfigurationTitle', 'Window'),
    type: 'object'
});

export const Extensions = { ConfigurationMigration: 'base.contributions.configuration.migration' };

type ConfigurationValue = { value: unknown };
export type ConfigurationKeyValuePairs = [string, ConfigurationValue][];
export type ConfigurationMigrationFn = (
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    value: any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    valueAccessor: (key: string, target?: ConfigurationTarget) => any
) => ConfigurationValue | ConfigurationKeyValuePairs | Promise<ConfigurationValue | ConfigurationKeyValuePairs>;
export type ConfigurationMigration = {
    key: string;
    migrateFn: ConfigurationMigrationFn;
    includeApplication?: boolean;
    /**
     * Migrates the local and the remote user settings each where it is, rather than the user settings they merge into,
     * whose writes go to the local or the remote settings by key: a value set only in the remote settings is then not
     * moved to a new key in the local settings.
     */
    migrateUserSettingsSeparately?: boolean;
};

export interface IConfigurationMigrationRegistry {
    registerConfigurationMigrations(configurationMigrations: ConfigurationMigration[]): void;
}

class ConfigurationMigrationRegistry implements IConfigurationMigrationRegistry {
    readonly migrations: ConfigurationMigration[] = [];

    private readonly _onDidRegisterConfigurationMigrations = new Emitter<ConfigurationMigration[]>();
    readonly onDidRegisterConfigurationMigration = this._onDidRegisterConfigurationMigrations.event;

    registerConfigurationMigrations(configurationMigrations: ConfigurationMigration[]): void {
        this.migrations.push(...configurationMigrations);
    }
}

const configurationMigrationRegistry = new ConfigurationMigrationRegistry();
Registry.add(Extensions.ConfigurationMigration, configurationMigrationRegistry);

export class ConfigurationMigrationWorkbenchContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.configurationMigration';

    constructor(
        @IConfigurationService
        private readonly configurationService: IConfigurationService,
        @IWorkspaceContextService
        private readonly workspaceService: IWorkspaceContextService
    ) {
        super();
        this._register(
            this.workspaceService.onDidChangeWorkspaceFolders(async (e) => {
                for (const folder of e.added) {
                    await this.migrateConfigurationsForFolder(folder, configurationMigrationRegistry.migrations);
                }
            })
        );
        this.migrateConfigurations(configurationMigrationRegistry.migrations)?.catch(onUnexpectedError);
        this._register(
            configurationMigrationRegistry.onDidRegisterConfigurationMigration((migration) =>
                this.migrateConfigurations(migration)
            )
        );
    }

    private async migrateConfigurations(migrations: ConfigurationMigration[]): Promise<void> {
        await this.migrateConfigurationsForFolder(undefined, migrations);
        for (const folder of this.workspaceService.getWorkspace().folders) {
            await this.migrateConfigurationsForFolder(folder, migrations);
        }
    }

    private async migrateConfigurationsForFolder(
        folder: IWorkspaceFolder | undefined,
        migrations: ConfigurationMigration[]
    ): Promise<void> {
        await Promise.all(
            migrations.map((migration) =>
                this.migrateConfigurationsForFolderAndOverride(migration, folder?.uri).catch(onUnexpectedError)
            )
        );
    }

    private async migrateConfigurationsForFolderAndOverride(
        migration: ConfigurationMigration,
        resource?: URI
    ): Promise<void> {
        const inspectData = this.configurationService.inspect(migration.key, { resource });

        const targetPairs: [keyof IConfigurationValue<unknown>, ConfigurationTarget][] =
            this.workspaceService.getWorkbenchState() === WorkbenchState.WORKSPACE
                ? [
                      ['user', ConfigurationTarget.USER],
                      ['userLocal', ConfigurationTarget.USER_LOCAL],
                      ['userRemote', ConfigurationTarget.USER_REMOTE],
                      ['workspace', ConfigurationTarget.WORKSPACE],
                      ['workspaceFolder', ConfigurationTarget.WORKSPACE_FOLDER]
                  ]
                : [
                      ['user', ConfigurationTarget.USER],
                      ['userLocal', ConfigurationTarget.USER_LOCAL],
                      ['userRemote', ConfigurationTarget.USER_REMOTE],
                      ['workspace', ConfigurationTarget.WORKSPACE]
                  ];
        if (migration.includeApplication) {
            targetPairs.unshift(['application', ConfigurationTarget.APPLICATION]);
        }
        if (migration.migrateUserSettingsSeparately) {
            targetPairs.splice(
                targetPairs.findIndex(([dataKey]) => dataKey === 'user'),
                1
            );
        }
        for (const [dataKey, target] of targetPairs) {
            const inspectValue = inspectData[dataKey] as IInspectValue<unknown> | undefined;
            if (!inspectValue) {
                continue;
            }

            const migrationValues: [[string, ConfigurationValue], string[]][] = [];

            if (inspectValue.value !== undefined) {
                const keyValuePairs = await this.runMigration(
                    migration,
                    dataKey,
                    inspectValue.value,
                    resource,
                    undefined
                );
                for (const keyValuePair of keyValuePairs ?? []) {
                    migrationValues.push([keyValuePair, []]);
                }
            }

            for (const { identifiers, value } of inspectValue.overrides ?? []) {
                if (value !== undefined) {
                    const keyValuePairs = await this.runMigration(migration, dataKey, value, resource, identifiers);
                    for (const keyValuePair of keyValuePairs ?? []) {
                        migrationValues.push([keyValuePair, identifiers]);
                    }
                }
            }

            if (migrationValues.length) {
                // apply migrations
                await Promise.allSettled(
                    migrationValues.map(async ([[key, value], overrideIdentifiers]) =>
                        this.configurationService.updateValue(
                            key,
                            value.value,
                            { resource, overrideIdentifiers },
                            target
                        )
                    )
                );
            }
        }
    }

    private async runMigration(
        migration: ConfigurationMigration,
        dataKey: keyof IConfigurationValue<unknown>,
        value: unknown,
        resource: URI | undefined,
        overrideIdentifiers: string[] | undefined
    ): Promise<ConfigurationKeyValuePairs | undefined> {
        const valueAccessor = (key: string, target?: ConfigurationTarget) => {
            const inspectData = this.configurationService.inspect(key, { resource });
            const targetDataKey = target === undefined ? dataKey : configurationTargetToDataKey.get(target);
            const inspectValue = targetDataKey
                ? (inspectData[targetDataKey] as IInspectValue<unknown> | undefined)
                : undefined;
            if (!inspectValue) {
                return undefined;
            }
            if (!overrideIdentifiers) {
                return inspectValue.value;
            }
            return inspectValue.overrides?.find(({ identifiers }) => equals(identifiers, overrideIdentifiers))?.value;
        };
        const result = await migration.migrateFn(value, valueAccessor);
        return Array.isArray(result) ? result : [[migration.key, result]];
    }
}

const configurationTargetToDataKey = new Map<ConfigurationTarget, keyof IConfigurationValue<unknown>>([
    [ConfigurationTarget.APPLICATION, 'application'],
    [ConfigurationTarget.USER, 'user'],
    [ConfigurationTarget.USER_LOCAL, 'userLocal'],
    [ConfigurationTarget.USER_REMOTE, 'userRemote'],
    [ConfigurationTarget.WORKSPACE, 'workspace'],
    [ConfigurationTarget.WORKSPACE_FOLDER, 'workspaceFolder']
]);

export class DynamicWorkbenchSecurityConfiguration extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.dynamicWorkbenchSecurityConfiguration';

    private readonly _ready = new DeferredPromise<void>();
    readonly ready = this._ready.p;

    constructor(
        @IRemoteAgentService
        private readonly remoteAgentService: IRemoteAgentService
    ) {
        super();

        this.create()?.catch(onUnexpectedError);
    }

    private async create(): Promise<void> {
        try {
            await this.doCreate();
        } finally {
            void this._ready.complete();
        }
    }

    private async doCreate(): Promise<void> {
        if (!isWindows) {
            const remoteEnvironment = await this.remoteAgentService.getEnvironment();
            if (remoteEnvironment?.os !== OperatingSystem.Windows) {
                return;
            }
        }

        // Windows: UNC allow list security configuration
        const registry = Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration);
        registry.registerConfiguration({
            ...securityConfigurationNodeBase,
            properties: {
                'security.allowedUNCHosts': {
                    type: 'array',
                    items: {
                        type: 'string',
                        pattern: '^[^\\\\]+$',
                        patternErrorMessage: localize(
                            'security.allowedUNCHosts.patternErrorMessage',
                            'UNC host names must not contain backslashes.'
                        )
                    },
                    default: [],
                    markdownDescription: localize(
                        'security.allowedUNCHosts',
                        'A set of UNC host names (without leading or trailing backslash, for example `192.168.0.1` or `my-server`) to allow without user confirmation. If a UNC host is being accessed that is not allowed via this setting or has not been acknowledged via user confirmation, an error will occur and the operation stopped. A restart is required when changing this setting. Find out more about this setting at https://aka.ms/vscode-windows-unc.'
                    ),
                    scope: ConfigurationScope.APPLICATION_MACHINE
                },
                'security.restrictUNCAccess': {
                    type: 'boolean',
                    default: true,
                    markdownDescription: localize(
                        'security.restrictUNCAccess',
                        'If enabled, only allows access to UNC host names that are allowed by the `#security.allowedUNCHosts#` setting or after user confirmation. Find out more about this setting at https://aka.ms/vscode-windows-unc.'
                    ),
                    scope: ConfigurationScope.APPLICATION_MACHINE
                }
            }
        });
    }
}

export const CONFIG_NEW_WINDOW_PROFILE = 'window.newWindowProfile';

export class DynamicWindowConfiguration extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.dynamicWindowConfiguration';

    private configurationNode: IConfigurationNode | undefined;
    private newWindowProfile: IUserDataProfile | undefined;

    constructor(
        @IUserDataProfilesService
        private readonly userDataProfilesService: IUserDataProfilesService,
        @IConfigurationService
        private readonly configurationService: IConfigurationService
    ) {
        super();
        this.registerNewWindowProfileConfiguration();
        this._register(
            this.userDataProfilesService.onDidChangeProfiles((_e) => this.registerNewWindowProfileConfiguration())
        );

        this.setNewWindowProfile();
        this.checkAndResetNewWindowProfileConfig();

        this._register(
            configurationService.onDidChangeConfiguration((e) => {
                if (e.source !== ConfigurationTarget.DEFAULT && e.affectsConfiguration(CONFIG_NEW_WINDOW_PROFILE)) {
                    this.setNewWindowProfile();
                }
            })
        );
        this._register(
            this.userDataProfilesService.onDidChangeProfiles(() => this.checkAndResetNewWindowProfileConfig())
        );
    }

    private registerNewWindowProfileConfiguration(): void {
        const registry = Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration);
        const configurationNode: IConfigurationNode = {
            ...windowConfigurationNodeBase,
            properties: {
                [CONFIG_NEW_WINDOW_PROFILE]: {
                    type: ['string', 'null'],
                    default: null,
                    enum: [...this.userDataProfilesService.profiles.map((profile) => profile.name), null],
                    enumItemLabels: [
                        ...this.userDataProfilesService.profiles.map(() => ''),
                        localize('active window', 'Active Window')
                    ],
                    description: localize(
                        'newWindowProfile',
                        'Specifies the profile to use when opening a new window. If a profile name is provided, the new window will use that profile. If no profile name is provided, the new window will use the profile of the active window or the Default profile if no active window exists.'
                    ),
                    scope: ConfigurationScope.APPLICATION
                }
            }
        };
        if (this.configurationNode) {
            registry.updateConfigurations({ add: [configurationNode], remove: [this.configurationNode] });
        } else {
            registry.registerConfiguration(configurationNode);
        }
        this.configurationNode = configurationNode;
    }

    private setNewWindowProfile(): void {
        const newWindowProfileName = this.configurationService.getValue(CONFIG_NEW_WINDOW_PROFILE);
        this.newWindowProfile = newWindowProfileName
            ? this.userDataProfilesService.profiles.find((profile) => profile.name === newWindowProfileName)
            : undefined;
    }

    private checkAndResetNewWindowProfileConfig(): void {
        const newWindowProfileName = this.configurationService.getValue(CONFIG_NEW_WINDOW_PROFILE);
        if (!newWindowProfileName) {
            return;
        }
        const profile = this.newWindowProfile
            ? this.userDataProfilesService.profiles.find((profile) => profile.id === this.newWindowProfile!.id)
            : undefined;
        if (newWindowProfileName === profile?.name) {
            return;
        }
        this.configurationService.updateValue(CONFIG_NEW_WINDOW_PROFILE, profile?.name)?.catch(onUnexpectedError);
    }
}
