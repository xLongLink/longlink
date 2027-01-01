/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { runWhenWindowIdle } from '@vswork/core/browser/dom.js';
import { renderAsPlaintext } from '@vswork/core/browser/markdownRenderer.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { delta, distinct, equals as arrayEquals } from '@vswork/core/common/arrays.js';
import { Barrier, Delayer, Promises, Queue } from '@vswork/core/common/async.js';
import { IStringDictionary } from '@vswork/core/common/collections.js';
import { toErrorMessage } from '@vswork/core/common/errorMessage.js';
import { handleAsync, onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { IJSONSchema, IJSONSchemaMap } from '@vswork/core/common/jsonSchema.js';
import { Disposable, DisposableMap, DisposableStore, MutableDisposable } from '@vswork/core/common/lifecycle.js';
import { ResourceMap } from '@vswork/core/common/map.js';
import { equals } from '@vswork/core/common/objects.js';
import { mark } from '@vswork/core/common/performance.js';
import { isEqual } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import {
    ConfigurationTarget,
    ConfigurationTargetToString,
    IConfigurationChange,
    IConfigurationChangeEvent,
    IConfigurationData,
    IConfigurationOverrides,
    IConfigurationService,
    IConfigurationUpdateOptions,
    IConfigurationUpdateOverrides,
    IConfigurationValue,
    isConfigurationOverrides,
    isConfigurationUpdateOverrides
} from '@vswork/platform/configuration/common/configuration.js';
import {
    ConfigurationChangeEvent,
    ConfigurationModel,
    mergeChanges
} from '@vswork/platform/configuration/common/configurationModels.js';
import {
    allSettings,
    applicationMachineSettings,
    applicationSettings,
    configurationDefaultsSchemaId,
    ConfigurationScope,
    Extensions,
    IConfigurationPropertySchema,
    IConfigurationRegistry,
    keyFromOverrideIdentifiers,
    machineOverridableSettings,
    machineSettings,
    OVERRIDE_PROPERTY_PATTERN,
    resourceLanguageSettingsSchemaId,
    resourceSettings,
    windowSettings
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import {
    IPolicyConfiguration,
    NullPolicyConfiguration,
    PolicyConfiguration
} from '@vswork/platform/configuration/common/configurations.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import {
    Extensions as JSONExtensions,
    IJSONContributionRegistry
} from '@vswork/platform/jsonschemas/common/jsonContributionRegistry.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IPolicyService, NullPolicyService } from '@vswork/platform/policy/common/policy.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { IUserDataProfile, IUserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfile.js';
import {
    getWorkspaceScope,
    IAnyWorkspaceIdentifier,
    IEmptyWorkspaceIdentifier,
    ISingleFolderWorkspaceIdentifier,
    isSingleFolderWorkspaceIdentifier,
    isWorkspaceFolder,
    isWorkspaceIdentifier,
    IWorkspaceContextService,
    IWorkspaceFolder,
    IWorkspaceFoldersChangeEvent,
    IWorkspaceFoldersWillChangeEvent,
    IWorkspaceIdentifier,
    toWorkspaceFolder,
    WorkbenchMode,
    WorkbenchState,
    Workspace as BaseWorkspace,
    WorkspaceFolder
} from '@vswork/platform/workspace/common/workspace.js';
import { IWorkspaceTrustManagementService } from '@vswork/platform/workspace/common/workspaceTrust.js';
import {
    getStoredWorkspaceFolder,
    isStoredWorkspaceFolder,
    IStoredWorkspaceFolder,
    IWorkspaceFolderCreationData,
    toWorkspaceFolders
} from '@vswork/platform/workspaces/common/workspaces.js';

import { workbenchConfigurationNodeBase } from '@/vs/workbench/common/configuration.js';
import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@/vs/workbench/common/contributions.js';
import { IBrowserWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/browser/environmentService.js';
import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { IExtensionService } from '@/vs/workbench/services/extensions/common/extensions.js';
import { ILifecycleService, LifecyclePhase } from '@/vs/workbench/services/lifecycle/common/lifecycle.js';
import { fixSettingLinks } from '@/vs/workbench/services/preferences/common/preferencesModels.js';
import { IRemoteAgentService } from '@/vs/workbench/services/remote/common/remoteAgentService.js';
import {
    DidChangeUserDataProfileEvent,
    IUserDataProfileService
} from '@/vs/workbench/services/userDataProfile/common/userDataProfile.js';
import { IWorkbenchWorkspaceContextService } from '@/vs/workbench/services/workspaces/common/workbenchWorkspaceContextService.js';
import {
    APPLICATION_SCOPES,
    APPLY_ALL_PROFILES_SETTING,
    defaultSettingsSchemaId,
    FOLDER_CONFIG_FOLDER_NAME,
    folderSettingsSchemaId,
    getValueWithoutLayout,
    IConfigurationCache,
    ILayoutSettings,
    isLayoutOverridableSetting,
    IWorkbenchConfigurationService,
    layoutSettingsSchemaId,
    LOCAL_MACHINE_PROFILE_SCOPES,
    LOCAL_MACHINE_SCOPES,
    machineSettingsSchemaId,
    PROFILE_SCOPES,
    profileSettingsSchemaId,
    RestrictedSettings,
    userSettingsSchemaId,
    workspaceSettingsSchemaId
} from '@/vs/workbench/services/configuration/common/configuration.js';
import { ConfigurationEditing, EditableConfigurationTarget } from '@/vs/workbench/services/configuration/common/configurationEditing.js';
import { Configuration, createLayoutConfigurationModel, toLayoutSettings } from '@/vs/workbench/services/configuration/common/configurationModels.js';
import { IJSONEditingService } from '@/vs/workbench/services/configuration/common/jsonEditing.js';
import {
    ApplicationConfiguration,
    DefaultConfiguration,
    FolderConfiguration,
    LayoutConfiguration,
    RemoteUserConfiguration,
    UserConfiguration,
    WorkspaceConfiguration
} from '@/vs/workbench/services/configuration/browser/configuration.js';

function getLocalUserConfigurationScopes(
    userDataProfile: IUserDataProfile,
    hasRemote: boolean
): ConfigurationScope[] | undefined {
    const isDefaultProfile = userDataProfile.isDefault || userDataProfile.useDefaultFlags?.settings;
    if (isDefaultProfile) {
        return hasRemote ? LOCAL_MACHINE_SCOPES : undefined;
    }
    return hasRemote ? LOCAL_MACHINE_PROFILE_SCOPES : PROFILE_SCOPES;
}

class Workspace extends BaseWorkspace {
    initialized: boolean = false;
}

export class WorkspaceService
    extends Disposable
    implements IWorkbenchConfigurationService, IWorkbenchWorkspaceContextService
{
    public _serviceBrand: undefined;

    private workspace!: Workspace;
    private workbenchScope: { readonly uri: URI | undefined } | undefined;
    private initRemoteUserConfigurationBarrier: Barrier;
    private completeWorkspaceBarrier: Barrier;
    private readonly configurationCache: IConfigurationCache;
    private _configuration: Configuration;
    private initialized: boolean = false;
    private readonly defaultConfiguration: DefaultConfiguration;
    private readonly policyConfiguration: IPolicyConfiguration;
    private applicationConfiguration: ApplicationConfiguration | null = null;
    private readonly applicationConfigurationDisposables: DisposableStore;
    private readonly localUserConfiguration: UserConfiguration;
    private readonly remoteUserConfiguration: RemoteUserConfiguration | null = null;
    private readonly workspaceConfiguration: WorkspaceConfiguration;
    private cachedFolderConfigs: DisposableMap<URI, FolderConfiguration> = this._register(
        new DisposableMap(new ResourceMap())
    );
    private readonly workspaceEditingQueue: Queue<void>;

    private readonly _onDidChangeConfiguration: Emitter<IConfigurationChangeEvent> = this._register(
        new Emitter<IConfigurationChangeEvent>()
    );
    public readonly onDidChangeConfiguration: Event<IConfigurationChangeEvent> = this._onDidChangeConfiguration.event;

    protected readonly _onWillChangeWorkspaceFolders: Emitter<IWorkspaceFoldersWillChangeEvent> = this._register(
        new Emitter<IWorkspaceFoldersWillChangeEvent>()
    );
    public readonly onWillChangeWorkspaceFolders: Event<IWorkspaceFoldersWillChangeEvent> =
        this._onWillChangeWorkspaceFolders.event;

    private readonly _onDidChangeWorkspaceFolders: Emitter<IWorkspaceFoldersChangeEvent> = this._register(
        new Emitter<IWorkspaceFoldersChangeEvent>()
    );
    public readonly onDidChangeWorkspaceFolders: Event<IWorkspaceFoldersChangeEvent> =
        this._onDidChangeWorkspaceFolders.event;

    private readonly _onDidChangeWorkspaceName: Emitter<void> = this._register(new Emitter<void>());
    public readonly onDidChangeWorkspaceName: Event<void> = this._onDidChangeWorkspaceName.event;

    private readonly _onDidChangeWorkbenchState: Emitter<WorkbenchState> = this._register(
        new Emitter<WorkbenchState>()
    );
    public readonly onDidChangeWorkbenchState: Event<WorkbenchState> = this._onDidChangeWorkbenchState.event;
    private readonly _onDidChangeWorkbenchScope: Emitter<URI | undefined> = this._register(
        new Emitter<URI | undefined>()
    );
    public readonly onDidChangeWorkbenchScope: Event<URI | undefined> = this._onDidChangeWorkbenchScope.event;
    private readonly _onDidChangeWorkbenchMode: Emitter<WorkbenchMode> = this._register(new Emitter<WorkbenchMode>());
    public readonly onDidChangeWorkbenchMode: Event<WorkbenchMode> = this._onDidChangeWorkbenchMode.event;

    private workbenchMode: WorkbenchMode = WorkbenchMode.Editor;

    private isWorkspaceTrusted: boolean = true;

    private _restrictedSettings: RestrictedSettings = { default: [] };
    get restrictedSettings() {
        return this._restrictedSettings;
    }
    private readonly _onDidChangeRestrictedSettings = this._register(new Emitter<RestrictedSettings>());
    public readonly onDidChangeRestrictedSettings = this._onDidChangeRestrictedSettings.event;

    private readonly configurationRegistry: IConfigurationRegistry;

    private instantiationService: IInstantiationService | undefined;
    private configurationEditing: Promise<ConfigurationEditing> | undefined;

    private _layoutSettings: ILayoutSettings | undefined;
    private layoutConfiguration: LayoutConfiguration | undefined;
    private readonly layoutConfigurationDisposables = this._register(new MutableDisposable<DisposableStore>());
    private readonly _onDidChangeLayoutSettings = this._register(new Emitter<void>());
    readonly onDidChangeLayoutSettings: Event<void> = this._onDidChangeLayoutSettings.event;

    constructor(
        { remoteAuthority, configurationCache }: { remoteAuthority?: string; configurationCache: IConfigurationCache },
        private readonly environmentService: IBrowserWorkbenchEnvironmentService,
        private readonly userDataProfileService: IUserDataProfileService,
        private readonly userDataProfilesService: IUserDataProfilesService,
        private readonly fileService: IFileService,
        private readonly remoteAgentService: IRemoteAgentService,
        private readonly uriIdentityService: IUriIdentityService,
        private readonly logService: ILogService,
        policyService: IPolicyService
    ) {
        super();

        this.configurationRegistry = Registry.as<IConfigurationRegistry>(Extensions.Configuration);

        this.initRemoteUserConfigurationBarrier = new Barrier();
        this.completeWorkspaceBarrier = new Barrier();
        this.defaultConfiguration = this._register(
            new DefaultConfiguration(
                userDataProfileService.currentProfile.id,
                configurationCache,
                environmentService,
                logService
            )
        );
        this.policyConfiguration =
            policyService instanceof NullPolicyService
                ? new NullPolicyConfiguration()
                : this._register(new PolicyConfiguration(this.defaultConfiguration, policyService, logService));
        this.configurationCache = configurationCache;
        this._configuration = new Configuration(
            this.defaultConfiguration.configurationModel,
            this.policyConfiguration.configurationModel,
            ConfigurationModel.createEmptyModel(logService),
            ConfigurationModel.createEmptyModel(logService),
            ConfigurationModel.createEmptyModel(logService),
            ConfigurationModel.createEmptyModel(logService),
            new ResourceMap(),
            ConfigurationModel.createEmptyModel(logService),
            new ResourceMap<ConfigurationModel>(),
            this.workspace,
            logService
        );
        this.applicationConfigurationDisposables = this._register(new DisposableStore());
        this.createApplicationConfiguration();
        this.localUserConfiguration = this._register(
            new UserConfiguration(
                userDataProfileService.currentProfile.settingsResource,
                userDataProfileService.currentProfile.tasksResource,
                userDataProfileService.currentProfile.mcpResource,
                { scopes: getLocalUserConfigurationScopes(userDataProfileService.currentProfile, !!remoteAuthority) },
                fileService,
                uriIdentityService,
                logService
            )
        );
        this._register(
            this.localUserConfiguration.onDidChangeConfiguration((userConfiguration) =>
                this.onLocalUserConfigurationChanged(userConfiguration)
            )
        );
        if (remoteAuthority) {
            const remoteUserConfiguration = (this.remoteUserConfiguration = this._register(
                new RemoteUserConfiguration(
                    remoteAuthority,
                    configurationCache,
                    fileService,
                    uriIdentityService,
                    remoteAgentService,
                    logService
                )
            ));
            this._register(
                remoteUserConfiguration.onDidInitialize((remoteUserConfigurationModel) => {
                    this._register(
                        remoteUserConfiguration.onDidChangeConfiguration((remoteUserConfigurationModel) =>
                            this.onRemoteUserConfigurationChanged(remoteUserConfigurationModel)
                        )
                    );
                    this.onRemoteUserConfigurationChanged(remoteUserConfigurationModel);
                    this.initRemoteUserConfigurationBarrier.open();
                })
            );
        } else {
            this.initRemoteUserConfigurationBarrier.open();
        }

        this.workspaceConfiguration = this._register(
            new WorkspaceConfiguration(configurationCache, fileService, uriIdentityService, logService)
        );
        // Changes of the workspace file are queued with the workspace edits and the workspaces the window shows, so that a
        // change of a workspace file the window no longer shows never applies to the workspace it shows
        this._register(
            this.workspaceConfiguration.onDidUpdateConfiguration((fromCache) => {
                this.workspaceEditingQueue
                    .queue(async () => {
                        await this.onWorkspaceConfigurationChanged(fromCache);
                        this.workspace.initialized = this.workspaceConfiguration.initialized;
                        this.checkAndMarkWorkspaceComplete(fromCache);
                    })
                    .catch(onUnexpectedError);
            })
        );

        this._register(
            this.defaultConfiguration.onDidChangeConfiguration(({ properties, defaults }) =>
                this.onDefaultConfigurationChanged(defaults, properties)
            )
        );
        this._register(
            this.policyConfiguration.onDidChangeConfiguration((configurationModel) =>
                this.onPolicyConfigurationChanged(configurationModel)
            )
        );
        this._register(userDataProfileService.onDidChangeCurrentProfile((e) => this.onUserDataProfileChanged(e)));

        this.workspaceEditingQueue = new Queue<void>();
    }

    private createApplicationConfiguration(): void {
        this.applicationConfigurationDisposables.clear();
        if (
            this.userDataProfileService.currentProfile.isDefault ||
            this.userDataProfileService.currentProfile.useDefaultFlags?.settings
        ) {
            this.applicationConfiguration = null;
        } else {
            this.applicationConfiguration = this.applicationConfigurationDisposables.add(
                this._register(
                    new ApplicationConfiguration(
                        this.userDataProfilesService,
                        this.fileService,
                        this.uriIdentityService,
                        this.logService
                    )
                )
            );
            this.applicationConfigurationDisposables.add(
                this.applicationConfiguration.onDidChangeConfiguration((configurationModel) =>
                    this.onApplicationConfigurationChanged(configurationModel)
                )
            );
        }
    }

    // Workspace Context Service Impl

    public async getCompleteWorkspace(): Promise<Workspace> {
        await this.completeWorkspaceBarrier.wait();
        return this.getWorkspace();
    }

    public getWorkspace(): Workspace {
        return this.workspace;
    }

    public getWorkbenchScope(): URI | undefined {
        return this.workbenchScope ? this.workbenchScope.uri : getWorkspaceScope(this.workspace);
    }

    public setWorkbenchScope(scope: URI | undefined): void {
        const previous = this.getWorkbenchScope();
        this.workbenchScope = { uri: scope };
        if (!this.uriIdentityService.extUri.isEqual(previous, scope)) {
            this._onDidChangeWorkbenchScope.fire(scope);
        }
    }

    public resetWorkbenchScope(): void {
        const previous = this.getWorkbenchScope();
        this.workbenchScope = undefined;
        const scope = this.getWorkbenchScope();
        if (!this.uriIdentityService.extUri.isEqual(previous, scope)) {
            this._onDidChangeWorkbenchScope.fire(scope);
        }
    }

    public getWorkbenchMode(): WorkbenchMode {
        return this.workbenchMode;
    }

    /**
     * Sets the mode the window shows its workspace in, independent of the workspace it shows. Queues with workspace
     * edits, so none interleave with it.
     */
    public setWorkbenchMode(mode: WorkbenchMode): Promise<void> {
        return this.workspaceEditingQueue.queue(() => {
            if (this.workbenchMode === mode) {
                return Promise.resolve();
            }
            this.workbenchMode = mode;
            this._onDidChangeWorkbenchMode.fire(mode);
            return Promise.resolve();
        });
    }

    public getWorkbenchState(): WorkbenchState {
        // Workspace has configuration file
        if (this.workspace.configuration) {
            return WorkbenchState.WORKSPACE;
        }

        // Folder has single root
        if (this.workspace.folders.length === 1) {
            return WorkbenchState.FOLDER;
        }

        // Empty
        return WorkbenchState.EMPTY;
    }

    public hasWorkspaceData(): boolean {
        return this.getWorkbenchState() !== WorkbenchState.EMPTY;
    }

    public getWorkspaceFolder(resource: URI): IWorkspaceFolder | null {
        return this.workspace.getFolder(resource);
    }

    public addFolders(foldersToAdd: IWorkspaceFolderCreationData[], index?: number): Promise<void> {
        return this.updateFolders(foldersToAdd, [], index);
    }

    public removeFolders(foldersToRemove: URI[]): Promise<void> {
        return this.updateFolders([], foldersToRemove);
    }

    public async updateFolders(
        foldersToAdd: IWorkspaceFolderCreationData[],
        foldersToRemove: URI[],
        index?: number
    ): Promise<void> {
        return this.workspaceEditingQueue.queue(() => this.doUpdateFolders(foldersToAdd, foldersToRemove, index));
    }

    /**
     * Moves the single folder of this workspace to `location`. Passing the workspace's `uri`
     * moves the folder back to its own location. The workspace identity (id, storage) is unchanged:
     * only the folder's effective `uri` changes.
     * `options.trusted` is the trust of the destination, which is applied before its settings are loaded
     * so that restricted settings are never applied while the destination is untrusted.
     * `options.isCurrent` is checked when the queued switch starts: a stale switch is skipped.
     * `options.onApplied` is called right after the switch was applied, before the next queued edit starts.
     * Resolves to whether the switch was not skipped.
     */
    public setFolderLocation(
        location: URI,
        options?: { readonly trusted?: boolean; readonly isCurrent?: () => boolean; readonly onApplied?: () => void }
    ): Promise<boolean> {
        let applied = false;
        return this.workspaceEditingQueue
            .queue(async () => {
                if (options?.isCurrent && !options.isCurrent()) {
                    return;
                }
                await this.doSetFolderLocation(location, options?.trusted);
                applied = true;
                try {
                    options?.onApplied?.(); // runs while this switch still owns the queue, so no other switch can change the folder first
                } catch (error) {
                    onUnexpectedError(error); // the switch was applied: a failing callback must not report it as failed
                }
            })
            .then(() => applied);
    }

    private async doSetFolderLocation(location: URI, trusted: boolean | undefined): Promise<void> {
        if (this.getWorkbenchState() !== WorkbenchState.FOLDER) {
            throw new Error('Folder locations are only supported in single-folder workspaces');
        }

        const folder = this.workspace.folders[0];
        if (this.uriIdentityService.extUri.isEqual(folder.uri, location)) {
            return; // already there
        }

        const workspace = new Workspace(
            this.workspace.id,
            [new WorkspaceFolder({ uri: location, name: folder.name, index: 0 }, { uri: location.toString() })],
            false,
            null,
            (uri) => this.uriIdentityService.extUri.ignorePathCasing(uri),
            undefined,
            this.workspace.uri
        );
        workspace.initialized = true;
        if (trusted !== undefined) {
            this.isWorkspaceTrusted = trusted;
        }
        // Keep session (memory) settings: the workspace is the same, only its folder location changed
        await this.updateWorkspaceAndInitializeConfiguration(workspace, true, true, true);
    }

    public isInsideWorkspace(resource: URI): boolean {
        return !!this.getWorkspaceFolder(resource);
    }

    public isCurrentWorkspace(
        workspaceIdOrFolder: IWorkspaceIdentifier | ISingleFolderWorkspaceIdentifier | URI
    ): boolean {
        switch (this.getWorkbenchState()) {
            case WorkbenchState.FOLDER: {
                let folderUri: URI | undefined = undefined;
                if (URI.isUri(workspaceIdOrFolder)) {
                    folderUri = workspaceIdOrFolder;
                } else if (isSingleFolderWorkspaceIdentifier(workspaceIdOrFolder)) {
                    folderUri = workspaceIdOrFolder.uri;
                }

                return (
                    URI.isUri(folderUri) &&
                    !!this.workspace.uri &&
                    this.uriIdentityService.extUri.isEqual(folderUri, this.workspace.uri)
                );
            }
            case WorkbenchState.WORKSPACE:
                // A window can show a workspace under its own workspace id, so it is also its workspace file
                return (
                    isWorkspaceIdentifier(workspaceIdOrFolder) &&
                    (this.workspace.id === workspaceIdOrFolder.id ||
                        this.uriIdentityService.extUri.isEqual(
                            this.workspace.configuration ?? undefined,
                            workspaceIdOrFolder.configPath
                        ))
                );
        }
        return false;
    }

    private async doUpdateFolders(
        foldersToAdd: IWorkspaceFolderCreationData[],
        foldersToRemove: URI[],
        index?: number
    ): Promise<void> {
        if (this.getWorkbenchState() !== WorkbenchState.WORKSPACE) {
            return Promise.resolve(undefined); // we need a workspace to begin with
        }

        if (foldersToAdd.length + foldersToRemove.length === 0) {
            return Promise.resolve(undefined); // nothing to do
        }

        let foldersHaveChanged: boolean;

        // Remove first (if any)
        let currentWorkspaceFolders = this.getWorkspace().folders;
        let newStoredFolders: IStoredWorkspaceFolder[] = currentWorkspaceFolders
            .map((f) => f.raw)
            .filter((folder, index): folder is IStoredWorkspaceFolder => {
                if (!isStoredWorkspaceFolder(folder)) {
                    return true; // keep entries which are unrelated
                }

                return !this.contains(foldersToRemove, currentWorkspaceFolders[index].uri); // keep entries which are unrelated
            });

        foldersHaveChanged = currentWorkspaceFolders.length !== newStoredFolders.length;

        // Add afterwards (if any)
        if (foldersToAdd.length) {
            // Recompute current workspace folders if we have folders to add
            const workspaceConfigPath = this.getWorkspace().configuration!;
            const workspaceConfigFolder = this.uriIdentityService.extUri.dirname(workspaceConfigPath);
            currentWorkspaceFolders = toWorkspaceFolders(
                newStoredFolders,
                workspaceConfigPath,
                this.uriIdentityService.extUri
            );
            const currentWorkspaceFolderUris = currentWorkspaceFolders.map((folder) => folder.uri);

            const storedFoldersToAdd: IStoredWorkspaceFolder[] = [];

            for (const folderToAdd of foldersToAdd) {
                const folderURI = folderToAdd.uri;
                if (this.contains(currentWorkspaceFolderUris, folderURI)) {
                    continue; // already existing
                }
                try {
                    const result = await this.fileService.stat(folderURI);
                    if (!result.isDirectory) {
                        continue;
                    }
                } catch {
                    /* Ignore */
                }
                storedFoldersToAdd.push(
                    getStoredWorkspaceFolder(
                        folderURI,
                        false,
                        folderToAdd.name,
                        workspaceConfigFolder,
                        this.uriIdentityService.extUri
                    )
                );
            }

            // Apply to array of newStoredFolders
            if (storedFoldersToAdd.length > 0) {
                foldersHaveChanged = true;

                if (typeof index === 'number' && index >= 0 && index < newStoredFolders.length) {
                    newStoredFolders = newStoredFolders.slice(0);
                    newStoredFolders.splice(index, 0, ...storedFoldersToAdd);
                } else {
                    newStoredFolders = [...newStoredFolders, ...storedFoldersToAdd];
                }
            }
        }

        // Set folders if we recorded a change
        if (foldersHaveChanged) {
            return this.setFolders(newStoredFolders);
        }

        return Promise.resolve(undefined);
    }

    private async setFolders(folders: IStoredWorkspaceFolder[]): Promise<void> {
        if (!this.instantiationService) {
            throw new Error(
                'Cannot update workspace folders because workspace service is not yet ready to accept writes.'
            );
        }

        await this.instantiationService.invokeFunction((accessor) =>
            this.workspaceConfiguration.setFolders(folders, accessor.get(IJSONEditingService))
        );
        return this.onWorkspaceConfigurationChanged(false);
    }

    private contains(resources: URI[], toCheck: URI): boolean {
        return resources.some((resource) => this.uriIdentityService.extUri.isEqual(resource, toCheck));
    }

    // Workspace Configuration Service Impl

    getConfigurationData(): IConfigurationData {
        return this._configuration.toData();
    }

    getValue<T>(): T;
    getValue<T>(section: string): T;
    getValue<T>(overrides: IConfigurationOverrides): T;
    getValue<T>(section: string, overrides: IConfigurationOverrides): T;
    getValue(arg1?: unknown, arg2?: unknown): unknown {
        const section = typeof arg1 === 'string' ? arg1 : undefined;
        const overrides = isConfigurationOverrides(arg1) ? arg1 : isConfigurationOverrides(arg2) ? arg2 : undefined;
        return this._configuration.getValue(section, overrides);
    }

    updateValue(key: string, value: unknown): Promise<void>;
    updateValue(
        key: string,
        value: unknown,
        overrides: IConfigurationOverrides | IConfigurationUpdateOverrides
    ): Promise<void>;
    updateValue(key: string, value: unknown, target: ConfigurationTarget): Promise<void>;
    updateValue(
        key: string,
        value: unknown,
        overrides: IConfigurationOverrides | IConfigurationUpdateOverrides,
        target: ConfigurationTarget,
        options?: IConfigurationUpdateOptions
    ): Promise<void>;
    async updateValue(
        key: string,
        value: unknown,
        arg3?: unknown,
        arg4?: unknown,
        options?: IConfigurationUpdateOptions
    ): Promise<void> {
        const overrides: IConfigurationUpdateOverrides | undefined = isConfigurationUpdateOverrides(arg3)
            ? arg3
            : isConfigurationOverrides(arg3)
              ? {
                    resource: arg3.resource,
                    overrideIdentifiers: arg3.overrideIdentifier ? [arg3.overrideIdentifier] : undefined
                }
              : undefined;
        const target: ConfigurationTarget | undefined = (overrides ? arg4 : arg3) as ConfigurationTarget | undefined;
        const targets: ConfigurationTarget[] = target ? [target] : [];

        if (overrides?.overrideIdentifiers) {
            overrides.overrideIdentifiers = distinct(overrides.overrideIdentifiers);
            overrides.overrideIdentifiers = overrides.overrideIdentifiers.length
                ? overrides.overrideIdentifiers
                : undefined;
        }

        if (!targets.length) {
            if (overrides?.overrideIdentifiers && overrides.overrideIdentifiers.length > 1) {
                throw new Error(
                    'Configuration Target is required while updating the value for multiple override identifiers'
                );
            }
            const inspect = this.inspect(key, {
                resource: overrides?.resource,
                overrideIdentifier: overrides?.overrideIdentifiers ? overrides.overrideIdentifiers[0] : undefined
            });
            targets.push(
                ...this.deriveConfigurationTargets(key, value, inspect, !!overrides?.overrideIdentifiers?.length)
            );

            // Remove the setting, if the value is same as default value and is updated only in user target
            if (
                equals(value, inspect.defaultValue) &&
                targets.length === 1 &&
                (targets[0] === ConfigurationTarget.USER || targets[0] === ConfigurationTarget.USER_LOCAL)
            ) {
                value = undefined;
            }

            // Resetting a setting of the active named layout sets it to its default value in the layout.
            // The layout does not keep a value that equals the value of the setting without the layout
            if (targets.length === 1 && targets[0] === ConfigurationTarget.LAYOUT) {
                value = value === undefined ? inspect.defaultValue : value;
                if (equals(value, getValueWithoutLayout(inspect))) {
                    value = undefined;
                }
            }
        }

        // The value is only written to the layout that is active now, never to a layout that becomes active before it is written
        if (targets.includes(ConfigurationTarget.LAYOUT) && !options?.layoutSettingsResource) {
            options = { ...options, layoutSettingsResource: this._layoutSettings?.resource };
        }

        await Promises.settled(
            targets.map((target) => this.writeConfigurationValue(key, value, target, overrides, options))
        );
    }

    async reloadConfiguration(target?: ConfigurationTarget | IWorkspaceFolder): Promise<void> {
        if (target === undefined) {
            this.reloadDefaultConfiguration();
            const application = await this.reloadApplicationConfiguration(true);
            const { local, remote } = await this.reloadUserConfiguration();
            await this.reloadWorkspaceConfiguration();
            await this.loadConfiguration(application, local, remote, true);
            await this.reloadLayoutConfiguration();
            return;
        }

        if (isWorkspaceFolder(target)) {
            await this.reloadWorkspaceFolderConfiguration(target);
            return;
        }

        switch (target) {
            case ConfigurationTarget.DEFAULT:
                this.reloadDefaultConfiguration();
                return;

            case ConfigurationTarget.USER: {
                const { local, remote } = await this.reloadUserConfiguration();
                await this.loadConfiguration(this._configuration.applicationConfiguration, local, remote, true);
                return;
            }
            case ConfigurationTarget.USER_LOCAL:
                await this.reloadLocalUserConfiguration();
                return;

            case ConfigurationTarget.USER_REMOTE:
                await this.reloadRemoteUserConfiguration();
                return;

            case ConfigurationTarget.WORKSPACE:
            case ConfigurationTarget.WORKSPACE_FOLDER:
                await this.reloadWorkspaceConfiguration();
                return;

            case ConfigurationTarget.LAYOUT:
                await this.reloadLayoutConfiguration();
                break;
        }
    }

    hasCachedConfigurationDefaultsOverrides(): boolean {
        return this.defaultConfiguration.hasCachedConfigurationDefaultsOverrides();
    }

    inspect<T>(key: string, overrides?: IConfigurationOverrides): IConfigurationValue<T> {
        return this._configuration.inspect<T>(key, overrides);
    }

    keys(): { default: string[]; policy: string[]; user: string[]; workspace: string[]; workspaceFolder: string[] } {
        return this._configuration.keys();
    }

    public async whenRemoteConfigurationLoaded(): Promise<void> {
        await this.initRemoteUserConfigurationBarrier.wait();
    }

    /**
     * At present, all workspaces (empty, single-folder, multi-root) in local and remote
     * can be initialized without requiring extension host except following case:
     *
     * A multi root workspace with .code-workspace file that has to be resolved by an extension.
     * Because of readonly `rootPath` property in extension API we have to resolve multi root workspace
     * before extension host starts so that `rootPath` can be set to first folder.
     *
     * This restriction is lifted partially for web in `MainThreadWorkspace`.
     * In web, we start extension host with empty `rootPath` in this case.
     *
     * Related root path issue discussion is being tracked here - https://github.com/microsoft/vscode/issues/69335
     *
     * A window can also show another workspace under its own workspace id, keeping its storage. A read of the previous
     * workspace file still under way is then dropped, so it never applies to the workspace shown.
     */
    async initialize(arg: IAnyWorkspaceIdentifier, folderLocation?: URI): Promise<void> {
        // The cached settings of a workspace file are keyed by the workspace id: another workspace file must not take the id over
        if (
            isWorkspaceIdentifier(arg) &&
            this.workspace?.id === arg.id &&
            !this.uriIdentityService.extUri.isEqual(this.workspace.configuration ?? undefined, arg.configPath) &&
            this.configurationCache.needsCaching(arg.configPath)
        ) {
            throw new Error(
                `Cannot show the workspace ${arg.configPath.toString()} under the id of another workspace: its settings are cached`
            );
        }

        mark('code/willInitWorkspaceService');

        const trigger = this.initialized;
        // A window that shows another workspace under its own workspace id keeps its session (memory) settings
        const preserveMemory = this.workspace?.id === arg.id;
        this.initialized = false;
        const workspace = await this.createWorkspace(arg, folderLocation);
        await this.updateWorkspaceAndInitializeConfiguration(workspace, trigger, preserveMemory);
        this.checkAndMarkWorkspaceComplete(false);

        mark('code/didInitWorkspaceService');
    }

    /**
     * Shows another workspace in the window, as {@link initialize} does, queued with the workspace edits and the changes
     * of the workspace file: a change of the workspace file shown before is applied before, and never to the workspace
     * shown. A window shows a workspace under its own workspace id this way, such as an editor window in Agents mode.
     * Must not be awaited from inside a task of that queue or from a participant of one, such as a participant of
     * {@link onWillChangeWorkspaceFolders}, which would never complete.
     */
    showWorkspace(identifier: IAnyWorkspaceIdentifier, folderLocation?: URI): Promise<void> {
        return this.workspaceEditingQueue.queue(() => this.initialize(identifier, folderLocation));
    }

    updateWorkspaceTrust(trusted: boolean): void {
        if (this.isWorkspaceTrusted !== trusted) {
            this.isWorkspaceTrusted = trusted;
            const data = this._configuration.toData();
            const keys: string[] = [];
            const folderConfigurationModels: (ConfigurationModel | undefined)[] = [];
            for (const folder of this.workspace.folders) {
                const folderConfiguration = this.cachedFolderConfigs.get(folder.uri);
                let configurationModel: ConfigurationModel | undefined;
                if (folderConfiguration) {
                    configurationModel = folderConfiguration.updateWorkspaceTrust(this.isWorkspaceTrusted);
                    keys.push(
                        ...this.getChangedKeys(
                            this._configuration.folderConfigurations.get(folder.uri),
                            configurationModel
                        )
                    );
                    this._configuration.updateFolderConfiguration(folder.uri, configurationModel);
                }
                folderConfigurationModels.push(configurationModel);
            }
            if (this.getWorkbenchState() === WorkbenchState.FOLDER) {
                if (folderConfigurationModels[0]) {
                    keys.push(
                        ...this.getChangedKeys(this._configuration.workspaceConfiguration, folderConfigurationModels[0])
                    );
                    this._configuration.updateWorkspaceConfiguration(folderConfigurationModels[0]);
                }
            } else if (this.getWorkbenchState() === WorkbenchState.WORKSPACE) {
                // Only a workspace has settings of a workspace file: one the window no longer shows must not bring them back
                const workspaceConfigurationModel = this.workspaceConfiguration.updateWorkspaceTrust(
                    this.isWorkspaceTrusted
                );
                keys.push(
                    ...this.getChangedKeys(this._configuration.workspaceConfiguration, workspaceConfigurationModel)
                );
                this._configuration.updateWorkspaceConfiguration(workspaceConfigurationModel);
            }
            this.updateRestrictedSettings();

            if (this.restrictedSettings.userLocal) {
                keys.push(...this.restrictedSettings.userLocal);
            }
            if (this.restrictedSettings.userRemote) {
                keys.push(...this.restrictedSettings.userRemote);
            }
            if (this.restrictedSettings.workspace) {
                keys.push(...this.restrictedSettings.workspace);
            }
            this.restrictedSettings.workspaceFolder?.forEach((value) => keys.push(...value));
            const changedKeys = distinct(keys);
            if (changedKeys.length) {
                this.triggerConfigurationChange(
                    { keys: changedKeys, overrides: [] },
                    { data, workspace: this.workspace },
                    ConfigurationTarget.WORKSPACE
                );
            }
        }
    }

    private getChangedKeys(from: ConfigurationModel | undefined, to: ConfigurationModel): string[] {
        const fromKeys = from?.keys ?? [];
        const fromKeySet = new Set(fromKeys);
        const toKeySet = new Set(to.keys);
        return [...to.keys.filter((key) => !fromKeySet.has(key)), ...fromKeys.filter((key) => !toKeySet.has(key))];
    }

    acquireInstantiationService(instantiationService: IInstantiationService): void {
        this.instantiationService = instantiationService;
    }

    isSettingAppliedForAllProfiles(key: string): boolean {
        const scope = this.configurationRegistry.getConfigurationProperties()[key]?.scope;
        if (scope && APPLICATION_SCOPES.includes(scope)) {
            return true;
        }
        const allProfilesSettings = this.getValue<string[]>(APPLY_ALL_PROFILES_SETTING) ?? [];
        return Array.isArray(allProfilesSettings) && allProfilesSettings.includes(key);
    }

    get layoutSettings(): ILayoutSettings | undefined {
        return this._layoutSettings;
    }

    setLayoutSettings(layout: ILayoutSettings | undefined, lastKnownSettings?: IStringDictionary<unknown>): void {
        const previous = this._layoutSettings;
        this._layoutSettings = layout;

        const resourceChanged = !isEqual(previous?.resource, layout?.resource);
        if (resourceChanged) {
            this.layoutConfiguration = undefined;
            this.layoutConfigurationDisposables.clear();
            if (layout) {
                const disposables = (this.layoutConfigurationDisposables.value = new DisposableStore());
                const layoutConfiguration = (this.layoutConfiguration = disposables.add(
                    new LayoutConfiguration(layout.resource, this.fileService, this.uriIdentityService, this.logService)
                ));
                disposables.add(
                    layoutConfiguration.onDidChangeConfiguration((configurationModel) =>
                        this.updateLayoutConfiguration(configurationModel)
                    )
                );
            }
        }

        if (resourceChanged || (layout && lastKnownSettings)) {
            this.updateLayoutConfiguration(
                createLayoutConfigurationModel(layout ? (lastKnownSettings ?? {}) : {}, this.logService)
            );
        }

        if (resourceChanged || previous?.name !== layout?.name) {
            this._onDidChangeLayoutSettings.fire();
        }
    }

    getLayoutConfiguration(): IStringDictionary<unknown> {
        return toLayoutSettings(this._configuration.layoutConfiguration);
    }

    isActiveLayoutSetting(key: string): boolean {
        return !!this._layoutSettings && isLayoutOverridableSetting(key);
    }

    private async reloadLayoutConfiguration(): Promise<void> {
        const layoutConfiguration = this.layoutConfiguration;
        if (!layoutConfiguration) {
            return;
        }

        const configurationModel = await layoutConfiguration.loadConfiguration();
        // Another named layout may have become active meanwhile
        if (layoutConfiguration === this.layoutConfiguration) {
            this.updateLayoutConfiguration(configurationModel);
        }
    }

    private updateLayoutConfiguration(layoutConfiguration: ConfigurationModel): void {
        const previous = { data: this._configuration.toData(), workspace: this.workspace };
        const change = this._configuration.compareAndUpdateLayoutConfiguration(layoutConfiguration);
        this.triggerConfigurationChange(change, previous, ConfigurationTarget.LAYOUT);
    }

    private async createWorkspace(arg: IAnyWorkspaceIdentifier, folderLocation?: URI): Promise<Workspace> {
        if (isWorkspaceIdentifier(arg)) {
            return this.createMultiFolderWorkspace(arg);
        }

        if (isSingleFolderWorkspaceIdentifier(arg)) {
            return this.createSingleFolderWorkspace(arg, folderLocation);
        }

        return this.createEmptyWorkspace(arg);
    }

    private async createMultiFolderWorkspace(workspaceIdentifier: IWorkspaceIdentifier): Promise<Workspace> {
        await this.workspaceConfiguration.initialize(
            { id: workspaceIdentifier.id, configPath: workspaceIdentifier.configPath },
            this.isWorkspaceTrusted
        );
        const workspaceConfigPath = workspaceIdentifier.configPath;
        const workspaceFolders = toWorkspaceFolders(
            this.workspaceConfiguration.getFolders(),
            workspaceConfigPath,
            this.uriIdentityService.extUri
        );
        const workspaceId = workspaceIdentifier.id;
        const workspace = new Workspace(
            workspaceId,
            workspaceFolders,
            this.workspaceConfiguration.isTransient(),
            workspaceConfigPath,
            (uri) => this.uriIdentityService.extUri.ignorePathCasing(uri),
            undefined
        );
        workspace.initialized = this.workspaceConfiguration.initialized;
        return workspace;
    }

    private createSingleFolderWorkspace(
        singleFolderWorkspaceIdentifier: ISingleFolderWorkspaceIdentifier,
        folderLocation?: URI
    ): Workspace {
        const primaryFolder = toWorkspaceFolder(singleFolderWorkspaceIdentifier.uri);
        const folder =
            folderLocation && !this.uriIdentityService.extUri.isEqual(folderLocation, primaryFolder.uri)
                ? new WorkspaceFolder(
                      { uri: folderLocation, name: primaryFolder.name, index: 0 },
                      { uri: folderLocation.toString() }
                  )
                : primaryFolder;
        const workspace = new Workspace(
            singleFolderWorkspaceIdentifier.id,
            [folder],
            false,
            null,
            (uri) => this.uriIdentityService.extUri.ignorePathCasing(uri),
            undefined,
            singleFolderWorkspaceIdentifier.uri
        );
        workspace.initialized = true;
        return workspace;
    }

    private createEmptyWorkspace(emptyWorkspaceIdentifier: IEmptyWorkspaceIdentifier): Promise<Workspace> {
        const workspace = new Workspace(emptyWorkspaceIdentifier.id, [], false, null, (uri) =>
            this.uriIdentityService.extUri.ignorePathCasing(uri)
        );
        workspace.initialized = true;
        return Promise.resolve(workspace);
    }

    private checkAndMarkWorkspaceComplete(fromCache: boolean): void {
        if (!this.completeWorkspaceBarrier.isOpen() && this.workspace.initialized) {
            this.completeWorkspaceBarrier.open();
            this.validateWorkspaceFoldersAndReload(fromCache)?.catch(onUnexpectedError);
        }
    }

    private async updateWorkspaceAndInitializeConfiguration(
        workspace: Workspace,
        trigger: boolean,
        preserveMemory: boolean = false,
        isFolderLocationChange: boolean = false
    ): Promise<void> {
        const hasWorkspaceBefore = !!this.workspace;
        let previousState: WorkbenchState | undefined;
        let previousWorkspacePath: string | undefined;
        let previousFolders: WorkspaceFolder[] = [];
        let previousScope: URI | undefined;
        let previousUri: URI | undefined;
        let previousWorkspace: Workspace | undefined;

        if (hasWorkspaceBefore) {
            previousState = this.getWorkbenchState();
            previousScope = this.getWorkbenchScope();
            previousWorkspacePath = this.workspace.configuration ? this.workspace.configuration.fsPath : undefined;
            previousFolders = this.workspace.folders;
            previousUri = this.workspace.uri;
            // The workspace is updated in place, so its settings change is computed against a copy of it
            previousWorkspace = new Workspace(
                this.workspace.id,
                previousFolders,
                this.workspace.transient,
                this.workspace.configuration,
                (uri) => this.uriIdentityService.extUri.ignorePathCasing(uri),
                this.workspace.name,
                previousUri
            );
            this.workspace.update(workspace);
        } else {
            this.workspace = workspace;
        }

        await this.initializeConfiguration(trigger, preserveMemory, previousWorkspace);

        // Trigger changes after configuration initialization so that configuration is up to date.
        if (hasWorkspaceBefore) {
            const newState = this.getWorkbenchState();
            if (previousState && newState !== previousState) {
                this._onDidChangeWorkbenchState.fire(newState);
            }

            const newWorkspacePath = this.workspace.configuration ? this.workspace.configuration.fsPath : undefined;
            // Also another folder, as a window shows under its own workspace id
            if (
                (previousWorkspacePath && newWorkspacePath !== previousWorkspacePath) ||
                newState !== previousState ||
                !this.uriIdentityService.extUri.isEqual(previousUri, this.workspace.uri)
            ) {
                this._onDidChangeWorkspaceName.fire();
            }

            const newScope = this.getWorkbenchScope();
            if (!this.uriIdentityService.extUri.isEqual(previousScope, newScope)) {
                this._onDidChangeWorkbenchScope.fire(newScope);
            }

            const folderChanges: IWorkspaceFoldersChangeEvent = {
                ...this.compareFolders(previousFolders, this.workspace.folders),
                ...(isFolderLocationChange ? { isFolderLocationChange: true } : {})
            };
            if (
                folderChanges &&
                (folderChanges.added.length || folderChanges.removed.length || folderChanges.changed.length)
            ) {
                await this.handleWillChangeWorkspaceFolders(folderChanges, false, isFolderLocationChange);
                this._onDidChangeWorkspaceFolders.fire(folderChanges);
            }
        }

        if (!this.localUserConfiguration.hasTasksLoaded) {
            // Reload local user configuration again to load user tasks
            this._register(
                runWhenWindowIdle(
                    mainWindow,
                    handleAsync(() =>
                        this.reloadLocalUserConfiguration(false, this._configuration.localUserConfiguration)
                    )
                )
            );
        }
    }

    private compareFolders(
        currentFolders: IWorkspaceFolder[],
        newFolders: IWorkspaceFolder[]
    ): IWorkspaceFoldersChangeEvent {
        const result: IWorkspaceFoldersChangeEvent = { added: [], removed: [], changed: [] };
        result.added = newFolders.filter(
            (newFolder) =>
                !currentFolders.some((currentFolder) => newFolder.uri.toString() === currentFolder.uri.toString())
        );
        for (let currentIndex = 0; currentIndex < currentFolders.length; currentIndex++) {
            const currentFolder = currentFolders[currentIndex];
            const newIndex = newFolders.findIndex((folder) => currentFolder.uri.toString() === folder.uri.toString());
            if (newIndex !== -1) {
                if (currentIndex !== newIndex || currentFolder.name !== newFolders[newIndex].name) {
                    result.changed.push(currentFolder);
                }
            } else {
                result.removed.push(currentFolder);
            }
        }
        return result;
    }

    private async initializeConfiguration(
        trigger: boolean,
        preserveMemory: boolean = false,
        previousWorkspace?: Workspace
    ): Promise<void> {
        await this.defaultConfiguration.initialize();

        const initPolicyConfigurationPromise = this.policyConfiguration.initialize();
        const initApplicationConfigurationPromise = this.applicationConfiguration
            ? this.applicationConfiguration.initialize()
            : Promise.resolve(ConfigurationModel.createEmptyModel(this.logService));
        const initUserConfiguration = async () => {
            mark('code/willInitUserConfiguration');
            const result = await Promise.all([
                this.localUserConfiguration.initialize(),
                this.remoteUserConfiguration
                    ? this.remoteUserConfiguration.initialize()
                    : Promise.resolve(ConfigurationModel.createEmptyModel(this.logService))
            ]);
            if (this.applicationConfiguration) {
                const applicationConfigurationModel = await initApplicationConfigurationPromise;
                result[0] = this.localUserConfiguration.reparse({
                    exclude: applicationConfigurationModel.getValue(APPLY_ALL_PROFILES_SETTING)
                });
            }
            mark('code/didInitUserConfiguration');
            return result;
        };

        const [, application, [local, remote]] = await Promise.all([
            initPolicyConfigurationPromise,
            initApplicationConfigurationPromise,
            initUserConfiguration()
        ]);

        mark('code/willInitWorkspaceConfiguration');
        await this.loadConfiguration(application, local, remote, trigger, preserveMemory, previousWorkspace);
        mark('code/didInitWorkspaceConfiguration');
    }

    private reloadDefaultConfiguration(): void {
        this.onDefaultConfigurationChanged(this.defaultConfiguration.reload());
    }

    private async reloadApplicationConfiguration(donotTrigger?: boolean): Promise<ConfigurationModel> {
        if (!this.applicationConfiguration) {
            return ConfigurationModel.createEmptyModel(this.logService);
        }
        const model = await this.applicationConfiguration.loadConfiguration();
        if (!donotTrigger) {
            this.onApplicationConfigurationChanged(model);
        }
        return model;
    }

    private async reloadUserConfiguration(): Promise<{ local: ConfigurationModel; remote: ConfigurationModel }> {
        const [local, remote] = await Promise.all([
            this.reloadLocalUserConfiguration(true),
            this.reloadRemoteUserConfiguration(true)
        ]);
        return { local, remote };
    }

    async reloadLocalUserConfiguration(
        donotTrigger?: boolean,
        settingsConfiguration?: ConfigurationModel
    ): Promise<ConfigurationModel> {
        const model = await this.localUserConfiguration.reload(settingsConfiguration);
        if (!donotTrigger) {
            this.onLocalUserConfigurationChanged(model);
        }
        return model;
    }

    private async reloadRemoteUserConfiguration(donotTrigger?: boolean): Promise<ConfigurationModel> {
        if (this.remoteUserConfiguration) {
            const model = await this.remoteUserConfiguration.reload();
            if (!donotTrigger) {
                this.onRemoteUserConfigurationChanged(model);
            }
            return model;
        }
        return ConfigurationModel.createEmptyModel(this.logService);
    }

    /**
     * Reloads the settings of the workspace shown, queued with the workspace edits and the workspaces the window shows.
     * Must not be awaited from inside a task of that queue or from a participant of one, which would never complete.
     */
    private reloadWorkspaceConfiguration(): Promise<void> {
        return this.workspaceEditingQueue.queue(() => this.doReloadWorkspaceConfiguration());
    }

    private async doReloadWorkspaceConfiguration(): Promise<void> {
        const workbenchState = this.getWorkbenchState();
        if (workbenchState === WorkbenchState.FOLDER) {
            return this.onWorkspaceFolderConfigurationChanged(this.workspace.folders[0]);
        }
        if (workbenchState === WorkbenchState.WORKSPACE) {
            return this.workspaceConfiguration.reload().then(() => this.onWorkspaceConfigurationChanged(false));
        }
    }

    private reloadWorkspaceFolderConfiguration(folder: IWorkspaceFolder): Promise<void> {
        return this.onWorkspaceFolderConfigurationChanged(folder);
    }

    private async loadConfiguration(
        applicationConfigurationModel: ConfigurationModel,
        userConfigurationModel: ConfigurationModel,
        remoteUserConfigurationModel: ConfigurationModel,
        trigger: boolean,
        preserveMemory: boolean = false,
        previousWorkspace?: Workspace
    ): Promise<void> {
        // reset caches
        this.cachedFolderConfigs.clearAndDisposeAll();

        const folders = this.workspace.folders;
        const folderConfigurations = await this.loadFolderConfigurations(folders);

        const workspaceConfiguration = this.getWorkspaceConfigurationModel(folderConfigurations);
        const folderConfigurationModels = new ResourceMap<ConfigurationModel>();
        folderConfigurations.forEach((folderConfiguration, index) =>
            folderConfigurationModels.set(folders[index].uri, folderConfiguration)
        );

        const currentConfiguration = this._configuration;
        const memoryConfiguration = preserveMemory
            ? currentConfiguration.memoryConfiguration
            : ConfigurationModel.createEmptyModel(this.logService);
        const memoryConfigurationByResource = preserveMemory
            ? currentConfiguration.memoryConfigurationByResource
            : new ResourceMap<ConfigurationModel>();
        this._configuration = new Configuration(
            this.defaultConfiguration.configurationModel,
            this.policyConfiguration.configurationModel,
            applicationConfigurationModel,
            userConfigurationModel,
            remoteUserConfigurationModel,
            workspaceConfiguration,
            folderConfigurationModels,
            memoryConfiguration,
            memoryConfigurationByResource,
            this.workspace,
            this.logService
        );
        this._configuration.updateLayoutConfiguration(currentConfiguration.layoutConfiguration);

        this.initialized = true;

        if (trigger) {
            const change = this._configuration.compare(currentConfiguration, previousWorkspace);
            this.triggerConfigurationChange(
                change,
                { data: currentConfiguration.toData(), workspace: previousWorkspace ?? this.workspace },
                ConfigurationTarget.WORKSPACE
            );
        }

        this.updateRestrictedSettings();
    }

    private getWorkspaceConfigurationModel(folderConfigurations: ConfigurationModel[]): ConfigurationModel {
        switch (this.getWorkbenchState()) {
            case WorkbenchState.FOLDER:
                return folderConfigurations[0];
            case WorkbenchState.WORKSPACE:
                return this.workspaceConfiguration.getConfiguration();
            default:
                return ConfigurationModel.createEmptyModel(this.logService);
        }
    }

    private onUserDataProfileChanged(e: DidChangeUserDataProfileEvent): void {
        e.join(
            (async () => {
                const promises: Promise<ConfigurationModel>[] = [];
                promises.push(
                    this.localUserConfiguration.reset(
                        e.profile.settingsResource,
                        e.profile.tasksResource,
                        e.profile.mcpResource,
                        { scopes: getLocalUserConfigurationScopes(e.profile, !!this.remoteUserConfiguration) }
                    )
                );
                if (
                    e.previous.isDefault !== e.profile.isDefault ||
                    !!e.previous.useDefaultFlags?.settings !== !!e.profile.useDefaultFlags?.settings
                ) {
                    this.createApplicationConfiguration();
                    if (this.applicationConfiguration) {
                        promises.push(this.reloadApplicationConfiguration(true));
                    }
                }
                let [localUser, application] = await Promise.all(promises);
                application = application ?? this._configuration.applicationConfiguration;
                if (this.applicationConfiguration) {
                    localUser = this.localUserConfiguration.reparse({
                        exclude: application.getValue(APPLY_ALL_PROFILES_SETTING)
                    });
                }
                await this.loadConfiguration(application, localUser, this._configuration.remoteUserConfiguration, true);
            })()
        );
    }

    private onDefaultConfigurationChanged(configurationModel: ConfigurationModel, properties?: string[]): void {
        if (this.workspace) {
            const previousData = this._configuration.toData();
            const change = this._configuration.compareAndUpdateDefaultConfiguration(configurationModel, properties);
            if (this.applicationConfiguration) {
                this._configuration.updateApplicationConfiguration(this.applicationConfiguration.reparse());
            }
            if (this.remoteUserConfiguration) {
                this._configuration.updateLocalUserConfiguration(this.localUserConfiguration.reparse());
                this._configuration.updateRemoteUserConfiguration(this.remoteUserConfiguration.reparse());
            }
            if (this.getWorkbenchState() === WorkbenchState.FOLDER) {
                const folderConfiguration = this.cachedFolderConfigs.get(this.workspace.folders[0].uri);
                if (folderConfiguration) {
                    this._configuration.updateWorkspaceConfiguration(folderConfiguration.reparse());
                    this._configuration.updateFolderConfiguration(
                        this.workspace.folders[0].uri,
                        folderConfiguration.reparse()
                    );
                }
            } else {
                if (this.getWorkbenchState() === WorkbenchState.WORKSPACE) {
                    // Only a workspace has settings of a workspace file: one the window no longer shows must not bring them back
                    this._configuration.updateWorkspaceConfiguration(
                        this.workspaceConfiguration.reparseWorkspaceSettings()
                    );
                }
                for (const folder of this.workspace.folders) {
                    const folderConfiguration = this.cachedFolderConfigs.get(folder.uri);
                    if (folderConfiguration) {
                        this._configuration.updateFolderConfiguration(folder.uri, folderConfiguration.reparse());
                    }
                }
            }
            this.triggerConfigurationChange(
                change,
                { data: previousData, workspace: this.workspace },
                ConfigurationTarget.DEFAULT
            );
            this.updateRestrictedSettings();

            // The settings of the active named layout ignore settings that were not registered when they were read
            if (!properties || properties.some((key) => isLayoutOverridableSetting(key))) {
                this.reloadLayoutConfiguration().catch(onUnexpectedError);
            }
        }
    }

    private onPolicyConfigurationChanged(policyConfiguration: ConfigurationModel): void {
        const previous = { data: this._configuration.toData(), workspace: this.workspace };
        const change = this._configuration.compareAndUpdatePolicyConfiguration(policyConfiguration);
        this.triggerConfigurationChange(change, previous, ConfigurationTarget.DEFAULT);
    }

    private onApplicationConfigurationChanged(applicationConfiguration: ConfigurationModel): void {
        const previous = { data: this._configuration.toData(), workspace: this.workspace };
        const previousAllProfilesSettings =
            this._configuration.applicationConfiguration.getValue<string[]>(APPLY_ALL_PROFILES_SETTING) ?? [];
        const change = this._configuration.compareAndUpdateApplicationConfiguration(applicationConfiguration);
        const currentAllProfilesSettings = this.getValue<string[]>(APPLY_ALL_PROFILES_SETTING) ?? [];
        const configurationProperties = this.configurationRegistry.getConfigurationProperties();
        const changedKeys: string[] = [];
        for (const changedKey of change.keys) {
            const scope = configurationProperties[changedKey]?.scope;
            if (scope && APPLICATION_SCOPES.includes(scope)) {
                changedKeys.push(changedKey);
                if (changedKey === APPLY_ALL_PROFILES_SETTING) {
                    for (const previousAllProfileSetting of previousAllProfilesSettings) {
                        if (!currentAllProfilesSettings.includes(previousAllProfileSetting)) {
                            changedKeys.push(previousAllProfileSetting);
                        }
                    }
                    for (const currentAllProfileSetting of currentAllProfilesSettings) {
                        if (!previousAllProfilesSettings.includes(currentAllProfileSetting)) {
                            changedKeys.push(currentAllProfileSetting);
                        }
                    }
                }
            } else if (currentAllProfilesSettings.includes(changedKey)) {
                changedKeys.push(changedKey);
            }
        }
        change.keys = changedKeys;
        if (change.keys.includes(APPLY_ALL_PROFILES_SETTING)) {
            this._configuration.updateLocalUserConfiguration(
                this.localUserConfiguration.reparse({ exclude: currentAllProfilesSettings })
            );
        }
        this.triggerConfigurationChange(change, previous, ConfigurationTarget.USER);
    }

    private onLocalUserConfigurationChanged(userConfiguration: ConfigurationModel): void {
        const previous = { data: this._configuration.toData(), workspace: this.workspace };
        const change = this._configuration.compareAndUpdateLocalUserConfiguration(userConfiguration);
        this.triggerConfigurationChange(change, previous, ConfigurationTarget.USER);
    }

    private onRemoteUserConfigurationChanged(userConfiguration: ConfigurationModel): void {
        const previous = { data: this._configuration.toData(), workspace: this.workspace };
        const change = this._configuration.compareAndUpdateRemoteUserConfiguration(userConfiguration);
        this.triggerConfigurationChange(change, previous, ConfigurationTarget.USER);
    }

    private async onWorkspaceConfigurationChanged(fromCache: boolean): Promise<void> {
        if (this.workspace && this.workspace.configuration) {
            let newFolders = toWorkspaceFolders(
                this.workspaceConfiguration.getFolders(),
                this.workspace.configuration,
                this.uriIdentityService.extUri
            );

            // Validate only if workspace is initialized
            if (this.workspace.initialized) {
                const { added, removed, changed } = this.compareFolders(this.workspace.folders, newFolders);

                /* If changed validate new folders */
                if (added.length || removed.length || changed.length) {
                    newFolders = await this.toValidWorkspaceFolders(newFolders);
                }
                /* Otherwise use existing */
                else {
                    newFolders = this.workspace.folders;
                }
            }

            await this.updateWorkspaceConfiguration(
                newFolders,
                this.workspaceConfiguration.getConfiguration(),
                fromCache
            );
        }
    }

    private updateRestrictedSettings(): void {
        const changed: string[] = [];

        const allProperties = this.configurationRegistry.getConfigurationProperties();
        const defaultRestrictedSettings: string[] = Object.keys(allProperties)
            .filter((key) => allProperties[key].restricted)
            .sort((a, b) => a.localeCompare(b));
        const defaultDelta = delta(defaultRestrictedSettings, this._restrictedSettings.default, (a, b) =>
            a.localeCompare(b)
        );
        changed.push(...defaultDelta.added, ...defaultDelta.removed);

        const application = (this.applicationConfiguration?.getRestrictedSettings() || []).sort((a, b) =>
            a.localeCompare(b)
        );
        const applicationDelta = delta(application, this._restrictedSettings.application || [], (a, b) =>
            a.localeCompare(b)
        );
        changed.push(...applicationDelta.added, ...applicationDelta.removed);

        const userLocal = this.localUserConfiguration.getRestrictedSettings().sort((a, b) => a.localeCompare(b));
        const userLocalDelta = delta(userLocal, this._restrictedSettings.userLocal || [], (a, b) => a.localeCompare(b));
        changed.push(...userLocalDelta.added, ...userLocalDelta.removed);

        const userRemote = (this.remoteUserConfiguration?.getRestrictedSettings() || []).sort((a, b) =>
            a.localeCompare(b)
        );
        const userRemoteDelta = delta(userRemote, this._restrictedSettings.userRemote || [], (a, b) =>
            a.localeCompare(b)
        );
        changed.push(...userRemoteDelta.added, ...userRemoteDelta.removed);

        const workspaceFolderMap = new ResourceMap<ReadonlyArray<string>>();
        for (const workspaceFolder of this.workspace.folders) {
            const cachedFolderConfig = this.cachedFolderConfigs.get(workspaceFolder.uri);
            const folderRestrictedSettings = (cachedFolderConfig?.getRestrictedSettings() || []).sort((a, b) =>
                a.localeCompare(b)
            );
            if (folderRestrictedSettings.length) {
                workspaceFolderMap.set(workspaceFolder.uri, folderRestrictedSettings);
            }
            const previous = this._restrictedSettings.workspaceFolder?.get(workspaceFolder.uri) || [];
            const workspaceFolderDelta = delta(folderRestrictedSettings, previous, (a, b) => a.localeCompare(b));
            changed.push(...workspaceFolderDelta.added, ...workspaceFolderDelta.removed);
        }

        const workspace =
            this.getWorkbenchState() === WorkbenchState.WORKSPACE
                ? this.workspaceConfiguration.getRestrictedSettings().sort((a, b) => a.localeCompare(b))
                : this.workspace.folders[0]
                  ? workspaceFolderMap.get(this.workspace.folders[0].uri) || []
                  : [];
        const workspaceDelta = delta(workspace, this._restrictedSettings.workspace || [], (a, b) => a.localeCompare(b));
        changed.push(...workspaceDelta.added, ...workspaceDelta.removed);

        if (changed.length) {
            this._restrictedSettings = {
                default: defaultRestrictedSettings,
                application: application.length ? application : undefined,
                userLocal: userLocal.length ? userLocal : undefined,
                userRemote: userRemote.length ? userRemote : undefined,
                workspace: workspace.length ? workspace : undefined,
                workspaceFolder: workspaceFolderMap.size ? workspaceFolderMap : undefined
            };
            this._onDidChangeRestrictedSettings.fire(this.restrictedSettings);
        }
    }

    private async updateWorkspaceConfiguration(
        workspaceFolders: WorkspaceFolder[],
        configuration: ConfigurationModel,
        fromCache: boolean
    ): Promise<void> {
        const previous = { data: this._configuration.toData(), workspace: this.workspace };
        const change = this._configuration.compareAndUpdateWorkspaceConfiguration(configuration);
        const changes = this.compareFolders(this.workspace.folders, workspaceFolders);
        if (changes.added.length || changes.removed.length || changes.changed.length) {
            this.workspace.folders = workspaceFolders;
            const change = await this.onFoldersChanged();
            await this.handleWillChangeWorkspaceFolders(changes, fromCache);
            this.triggerConfigurationChange(change, previous, ConfigurationTarget.WORKSPACE_FOLDER);
            this._onDidChangeWorkspaceFolders.fire(changes);
        } else {
            this.triggerConfigurationChange(change, previous, ConfigurationTarget.WORKSPACE);
        }
        this.updateRestrictedSettings();
    }

    private async handleWillChangeWorkspaceFolders(
        changes: IWorkspaceFoldersChangeEvent,
        fromCache: boolean,
        isFolderLocationChange?: boolean
    ): Promise<void> {
        const joiners: Promise<void>[] = [];
        this._onWillChangeWorkspaceFolders.fire({
            join(updateWorkspaceTrustStatePromise) {
                joiners.push(updateWorkspaceTrustStatePromise);
            },
            changes,
            fromCache,
            isFolderLocationChange
        });
        try {
            await Promises.settled(joiners);
        } catch {
            /* Ignore */
        }
    }

    private async onWorkspaceFolderConfigurationChanged(folder: IWorkspaceFolder): Promise<void> {
        const [folderConfiguration] = await this.loadFolderConfigurations([folder]);
        const previous = { data: this._configuration.toData(), workspace: this.workspace };
        const folderConfigurationChange = this._configuration.compareAndUpdateFolderConfiguration(
            folder.uri,
            folderConfiguration
        );
        if (this.getWorkbenchState() === WorkbenchState.FOLDER) {
            const workspaceConfigurationChange =
                this._configuration.compareAndUpdateWorkspaceConfiguration(folderConfiguration);
            this.triggerConfigurationChange(
                mergeChanges(folderConfigurationChange, workspaceConfigurationChange),
                previous,
                ConfigurationTarget.WORKSPACE
            );
        } else {
            this.triggerConfigurationChange(folderConfigurationChange, previous, ConfigurationTarget.WORKSPACE_FOLDER);
        }
        this.updateRestrictedSettings();
    }

    private async onFoldersChanged(): Promise<IConfigurationChange> {
        const changes: IConfigurationChange[] = [];

        // Remove the configurations of deleted folders
        for (const key of this.cachedFolderConfigs.keys()) {
            if (!this.workspace.folders.filter((folder) => folder.uri.toString() === key.toString())[0]) {
                this.cachedFolderConfigs.deleteAndDispose(key);
                changes.push(this._configuration.compareAndDeleteFolderConfiguration(key));
            }
        }

        const toInitialize = this.workspace.folders.filter((folder) => !this.cachedFolderConfigs.has(folder.uri));
        if (toInitialize.length) {
            const folderConfigurations = await this.loadFolderConfigurations(toInitialize);
            folderConfigurations.forEach((folderConfiguration, index) => {
                changes.push(
                    this._configuration.compareAndUpdateFolderConfiguration(
                        toInitialize[index].uri,
                        folderConfiguration
                    )
                );
            });
        }
        return mergeChanges(...changes);
    }

    private loadFolderConfigurations(folders: IWorkspaceFolder[]): Promise<ConfigurationModel[]> {
        return Promise.all([
            ...folders.map((folder) => {
                let folderConfiguration = this.cachedFolderConfigs.get(folder.uri);
                if (!folderConfiguration) {
                    folderConfiguration = new FolderConfiguration(
                        !this.initialized,
                        folder,
                        FOLDER_CONFIG_FOLDER_NAME,
                        this.getWorkbenchState(),
                        this.isWorkspaceTrusted,
                        this.fileService,
                        this.uriIdentityService,
                        this.logService,
                        this.configurationCache,
                        [],
                        folder.uri.scheme === 'vswork' ? this.environmentService.options?.workspaceConfiguration : undefined
                    );
                    folderConfiguration.addRelated(
                        folderConfiguration.onDidChange(() => this.onWorkspaceFolderConfigurationChanged(folder))
                    );
                    this.cachedFolderConfigs.set(folder.uri, folderConfiguration);
                }
                return folderConfiguration.loadConfiguration();
            })
        ]);
    }

    private validateWorkspaceFoldersAndReload(fromCache: boolean): Promise<void> {
        return this.workspaceEditingQueue.queue(() => this.doValidateWorkspaceFoldersAndReload(fromCache));
    }

    private async doValidateWorkspaceFoldersAndReload(fromCache: boolean): Promise<void> {
        const folders = this.workspace.folders;
        const validWorkspaceFolders = await this.toValidWorkspaceFolders(folders);
        if (folders !== this.workspace.folders) {
            // Folders changed (e.g. a folder location switch) while validating; the result is stale
            return;
        }
        const { removed } = this.compareFolders(this.workspace.folders, validWorkspaceFolders);
        if (removed.length) {
            await this.updateWorkspaceConfiguration(
                validWorkspaceFolders,
                this.workspaceConfiguration.getConfiguration(),
                fromCache
            );
        }
    }

    // Filter out workspace folders which are files (not directories)
    // Workspace folders those cannot be resolved are not filtered because they are handled by the Explorer.
    private async toValidWorkspaceFolders(workspaceFolders: WorkspaceFolder[]): Promise<WorkspaceFolder[]> {
        const validWorkspaceFolders: WorkspaceFolder[] = [];
        for (const workspaceFolder of workspaceFolders) {
            try {
                const result = await this.fileService.stat(workspaceFolder.uri);
                if (!result.isDirectory) {
                    continue;
                }
            } catch (e) {
                this.logService.warn(
                    `Ignoring the error while validating workspace folder ${workspaceFolder.uri.toString()} - ${toErrorMessage(e)}`
                );
            }
            validWorkspaceFolders.push(workspaceFolder);
        }
        return validWorkspaceFolders;
    }

    private async writeConfigurationValue(
        key: string,
        value: unknown,
        target: ConfigurationTarget,
        overrides: IConfigurationUpdateOverrides | undefined,
        options?: IConfigurationUpdateOptions
    ): Promise<void> {
        if (!this.instantiationService) {
            throw new Error(
                'Cannot write configuration because the configuration service is not yet ready to accept writes.'
            );
        }

        if (target === ConfigurationTarget.DEFAULT) {
            throw new Error('Invalid configuration target');
        }

        if (target === ConfigurationTarget.MEMORY) {
            const previous = { data: this._configuration.toData(), workspace: this.workspace };
            this._configuration.updateValue(key, value, overrides);
            this.triggerConfigurationChange(
                {
                    keys: overrides?.overrideIdentifiers?.length
                        ? [keyFromOverrideIdentifiers(overrides.overrideIdentifiers), key]
                        : [key],
                    overrides: overrides?.overrideIdentifiers?.length
                        ? overrides.overrideIdentifiers.map((overrideIdentifier) => [overrideIdentifier, [key]])
                        : []
                },
                previous,
                target
            );
            return;
        }

        const editableConfigurationTarget = this.toEditableConfigurationTarget(target, key);
        if (!editableConfigurationTarget) {
            throw new Error('Invalid configuration target');
        }

        if (editableConfigurationTarget === EditableConfigurationTarget.USER_REMOTE && !this.remoteUserConfiguration) {
            throw new Error('Invalid configuration target');
        }

        if (overrides?.overrideIdentifiers?.length && overrides.overrideIdentifiers.length > 1) {
            const configurationModel = this.getConfigurationModelForEditableConfigurationTarget(
                editableConfigurationTarget,
                overrides.resource
            );
            if (configurationModel) {
                const overrideIdentifiers = overrides.overrideIdentifiers.sort();
                const existingOverrides = configurationModel.overrides.find((override) =>
                    arrayEquals([...override.identifiers].sort(), overrideIdentifiers)
                );
                if (existingOverrides) {
                    overrides.overrideIdentifiers = existingOverrides.identifiers;
                }
            }
        }

        // Use same instance of ConfigurationEditing to make sure all writes go through the same queue
        this.configurationEditing =
            this.configurationEditing ?? this.createConfigurationEditingService(this.instantiationService);
        await (
            await this.configurationEditing
        ).writeConfiguration(editableConfigurationTarget, { key, value }, { scopes: overrides, ...options });
        switch (editableConfigurationTarget) {
            case EditableConfigurationTarget.USER_LOCAL:
                if (this.applicationConfiguration && this.isSettingAppliedForAllProfiles(key)) {
                    await this.reloadApplicationConfiguration();
                } else {
                    await this.reloadLocalUserConfiguration();
                }
                return;
            case EditableConfigurationTarget.USER_REMOTE:
                return this.reloadRemoteUserConfiguration().then(() => undefined);
            case EditableConfigurationTarget.WORKSPACE:
                return this.reloadWorkspaceConfiguration();
            case EditableConfigurationTarget.WORKSPACE_FOLDER: {
                const workspaceFolder =
                    overrides && overrides.resource ? this.workspace.getFolder(overrides.resource) : null;
                if (workspaceFolder) {
                    return this.reloadWorkspaceFolderConfiguration(workspaceFolder);
                }
                return;
            }
            case EditableConfigurationTarget.LAYOUT:
                return this.reloadLayoutConfiguration();
        }
    }

    private async createConfigurationEditingService(
        instantiationService: IInstantiationService
    ): Promise<ConfigurationEditing> {
        const remoteSettingsResource = (await this.remoteAgentService.getEnvironment())?.settingsPath ?? null;
        return instantiationService.createInstance(ConfigurationEditing, remoteSettingsResource);
    }

    private getConfigurationModelForEditableConfigurationTarget(
        target: EditableConfigurationTarget,
        resource?: URI | null
    ): ConfigurationModel | undefined {
        switch (target) {
            case EditableConfigurationTarget.USER_LOCAL:
                return this._configuration.localUserConfiguration;
            case EditableConfigurationTarget.USER_REMOTE:
                return this._configuration.remoteUserConfiguration;
            case EditableConfigurationTarget.WORKSPACE:
                return this._configuration.workspaceConfiguration;
            case EditableConfigurationTarget.WORKSPACE_FOLDER:
                return resource ? this._configuration.folderConfigurations.get(resource) : undefined;
            case EditableConfigurationTarget.LAYOUT:
                return this._configuration.layoutConfiguration;
        }
    }

    getConfigurationModel(target: ConfigurationTarget, resource?: URI | null): ConfigurationModel | undefined {
        switch (target) {
            case ConfigurationTarget.USER_LOCAL:
                return this._configuration.localUserConfiguration;
            case ConfigurationTarget.USER_REMOTE:
                return this._configuration.remoteUserConfiguration;
            case ConfigurationTarget.WORKSPACE:
                return this._configuration.workspaceConfiguration;
            case ConfigurationTarget.WORKSPACE_FOLDER:
                return resource ? this._configuration.folderConfigurations.get(resource) : undefined;
            case ConfigurationTarget.LAYOUT:
                return this._configuration.layoutConfiguration;
            default:
                return undefined;
        }
    }

    private deriveConfigurationTargets(
        key: string,
        value: unknown,
        inspect: IConfigurationValue<unknown>,
        languageSpecific: boolean
    ): ConfigurationTarget[] {
        if (equals(value, inspect.value)) {
            return [];
        }

        // Changes of a setting the active named layout can define belong to that layout
        if (this.isActiveLayoutSetting(key) && !languageSpecific) {
            return [ConfigurationTarget.LAYOUT];
        }

        const definedTargets: ConfigurationTarget[] = [];
        if (inspect.workspaceFolderValue !== undefined) {
            definedTargets.push(ConfigurationTarget.WORKSPACE_FOLDER);
        }
        if (inspect.workspaceValue !== undefined) {
            definedTargets.push(ConfigurationTarget.WORKSPACE);
        }
        if (inspect.userRemoteValue !== undefined) {
            definedTargets.push(ConfigurationTarget.USER_REMOTE);
        }
        if (inspect.userLocalValue !== undefined) {
            definedTargets.push(ConfigurationTarget.USER_LOCAL);
        }
        if (inspect.applicationValue !== undefined) {
            definedTargets.push(ConfigurationTarget.APPLICATION);
        }

        if (value === undefined) {
            // Remove the setting in all defined targets
            return definedTargets;
        }

        return [definedTargets[0] || ConfigurationTarget.USER];
    }

    private triggerConfigurationChange(
        change: IConfigurationChange,
        previous: { data: IConfigurationData; workspace?: Workspace } | undefined,
        target: ConfigurationTarget
    ): void {
        if (change.keys.length) {
            if (target !== ConfigurationTarget.DEFAULT) {
                this.logService.debug(
                    `Configuration keys changed in ${ConfigurationTargetToString(target)} target`,
                    ...change.keys
                );
            }
            const configurationChangeEvent = new ConfigurationChangeEvent(
                change,
                previous,
                this._configuration,
                this.workspace,
                this.logService
            );
            configurationChangeEvent.source = target;
            this._onDidChangeConfiguration.fire(configurationChangeEvent);
        }
    }

    private toEditableConfigurationTarget(
        target: ConfigurationTarget,
        key: string
    ): EditableConfigurationTarget | null {
        if (target === ConfigurationTarget.APPLICATION) {
            return EditableConfigurationTarget.USER_LOCAL;
        }
        if (target === ConfigurationTarget.USER) {
            if (this.remoteUserConfiguration) {
                const scope = this.configurationRegistry.getConfigurationProperties()[key]?.scope;
                if (
                    scope === ConfigurationScope.MACHINE ||
                    scope === ConfigurationScope.MACHINE_OVERRIDABLE ||
                    scope === ConfigurationScope.APPLICATION_MACHINE
                ) {
                    return EditableConfigurationTarget.USER_REMOTE;
                }
                if (this.inspect(key).userRemoteValue !== undefined) {
                    return EditableConfigurationTarget.USER_REMOTE;
                }
            }
            return EditableConfigurationTarget.USER_LOCAL;
        }
        if (target === ConfigurationTarget.USER_LOCAL) {
            return EditableConfigurationTarget.USER_LOCAL;
        }
        if (target === ConfigurationTarget.USER_REMOTE) {
            return EditableConfigurationTarget.USER_REMOTE;
        }
        if (target === ConfigurationTarget.WORKSPACE) {
            return EditableConfigurationTarget.WORKSPACE;
        }
        if (target === ConfigurationTarget.WORKSPACE_FOLDER) {
            return EditableConfigurationTarget.WORKSPACE_FOLDER;
        }
        if (target === ConfigurationTarget.LAYOUT) {
            return EditableConfigurationTarget.LAYOUT;
        }
        return null;
    }
}

class RegisterConfigurationSchemasContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.registerConfigurationSchemas';

    private readonly layoutSettingsSchemaAssociation = this._register(new MutableDisposable());

    constructor(
        @IWorkspaceContextService
        private readonly workspaceContextService: IWorkspaceContextService,
        @IWorkbenchEnvironmentService
        private readonly environmentService: IWorkbenchEnvironmentService,
        @IWorkspaceTrustManagementService
        private readonly workspaceTrustManagementService: IWorkspaceTrustManagementService,
        @IExtensionService extensionService: IExtensionService,
        @ILifecycleService lifecycleService: ILifecycleService,
        @IWorkbenchConfigurationService
        private readonly configurationService: IWorkbenchConfigurationService
    ) {
        super();

        this.associateLayoutSettingsSchema();
        this._register(configurationService.onDidChangeLayoutSettings(() => this.associateLayoutSettingsSchema()));

        extensionService
            .whenInstalledExtensionsRegistered()
            .then(() => {
                this.registerConfigurationSchemas();

                const configurationRegistry = Registry.as<IConfigurationRegistry>(Extensions.Configuration);
                const delayer = this._register(new Delayer<void>(50));
                this._register(
                    Event.any(
                        configurationRegistry.onDidUpdateConfiguration,
                        configurationRegistry.onDidSchemaChange,
                        workspaceTrustManagementService.onDidChangeTrust
                    )(() =>
                        delayer.trigger(
                            () => this.registerConfigurationSchemas(),
                            lifecycleService.phase === LifecyclePhase.Eventually
                                ? undefined
                                : 2500 /* delay longer in early phases */
                        )
                    )
                );
            })
            .catch(onUnexpectedError);
    }

    private registerConfigurationSchemas(): void {
        // Ensure deprecationMessage is plain text for properties where it was derived from
        // markdownDeprecationMessage, since the JSON editor diagnostics don't support markdown.
        for (const key of Object.keys(allSettings.properties)) {
            const prop = allSettings.properties[key];
            if (prop.markdownDeprecationMessage && prop.deprecationMessage === prop.markdownDeprecationMessage) {
                prop.deprecationMessage = renderAsPlaintext({
                    value: fixSettingLinks(prop.markdownDeprecationMessage)
                });
            }
        }

        const allSettingsSchema: IJSONSchema = {
            properties: allSettings.properties,
            patternProperties: allSettings.patternProperties,
            additionalProperties: true,
            allowTrailingCommas: true,
            allowComments: true
        };

        const userSettingsSchema: IJSONSchema = this.environmentService.remoteAuthority
            ? {
                  properties: Object.assign(
                      {},
                      applicationSettings.properties,
                      windowSettings.properties,
                      resourceSettings.properties
                  ),
                  patternProperties: allSettings.patternProperties,
                  additionalProperties: true,
                  allowTrailingCommas: true,
                  allowComments: true
              }
            : allSettingsSchema;

        const profileSettingsSchema: IJSONSchema = {
            properties: {
                ...machineSettings.properties,
                ...machineOverridableSettings.properties,
                ...windowSettings.properties,
                ...resourceSettings.properties
            },
            patternProperties: allSettings.patternProperties,
            additionalProperties: true,
            allowTrailingCommas: true,
            allowComments: true
        };

        const machineSettingsSchema: IJSONSchema = {
            properties: {
                ...applicationMachineSettings.properties,
                ...machineSettings.properties,
                ...machineOverridableSettings.properties,
                ...windowSettings.properties,
                ...resourceSettings.properties
            },
            patternProperties: allSettings.patternProperties,
            additionalProperties: true,
            allowTrailingCommas: true,
            allowComments: true
        };

        const workspaceSettingsSchema: IJSONSchema = {
            properties: Object.assign(
                {},
                this.checkAndFilterPropertiesRequiringTrust(machineOverridableSettings.properties),
                this.checkAndFilterPropertiesRequiringTrust(windowSettings.properties),
                this.checkAndFilterPropertiesRequiringTrust(resourceSettings.properties)
            ),
            patternProperties: allSettings.patternProperties,
            additionalProperties: true,
            allowTrailingCommas: true,
            allowComments: true
        };

        const defaultSettingsSchema = {
            properties: Object.keys(allSettings.properties).reduce<IJSONSchemaMap>((result, key) => {
                result[key] = Object.assign({ deprecationMessage: undefined }, allSettings.properties[key]);
                return result;
            }, {}),
            patternProperties: Object.keys(allSettings.patternProperties).reduce<IJSONSchemaMap>((result, key) => {
                result[key] = Object.assign({ deprecationMessage: undefined }, allSettings.patternProperties[key]);
                return result;
            }, {}),
            additionalProperties: true,
            allowTrailingCommas: true,
            allowComments: true
        };

        const folderSettingsSchema: IJSONSchema =
            WorkbenchState.WORKSPACE === this.workspaceContextService.getWorkbenchState()
                ? {
                      properties: Object.assign(
                          {},
                          this.checkAndFilterPropertiesRequiringTrust(machineOverridableSettings.properties),
                          this.checkAndFilterPropertiesRequiringTrust(resourceSettings.properties)
                      ),
                      patternProperties: allSettings.patternProperties,
                      additionalProperties: true,
                      allowTrailingCommas: true,
                      allowComments: true
                  }
                : workspaceSettingsSchema;

        // A named layout can only define the settings that are layout overridable, without language specific values
        const layoutSettingsSchema: IJSONSchema = {
            properties: Object.keys(allSettings.properties).reduce<IJSONSchemaMap>((result, key) => {
                if (allSettings.properties[key].layoutOverridable) {
                    result[key] = allSettings.properties[key];
                }
                return result;
            }, {}),
            additionalProperties: true,
            allowTrailingCommas: true,
            allowComments: true
        };

        const configDefaultsSchema: IJSONSchema = {
            type: 'object',
            description: localize('configurationDefaults.description', 'Contribute defaults for configurations'),
            properties: Object.assign(
                {},
                this.filterDefaultOverridableProperties(machineOverridableSettings.properties),
                this.filterDefaultOverridableProperties(windowSettings.properties),
                this.filterDefaultOverridableProperties(resourceSettings.properties)
            ),
            patternProperties: {
                [OVERRIDE_PROPERTY_PATTERN]: { type: 'object', default: {}, $ref: resourceLanguageSettingsSchemaId }
            },
            additionalProperties: false
        };
        this.registerSchemas({
            defaultSettingsSchema,
            userSettingsSchema,
            profileSettingsSchema,
            machineSettingsSchema,
            workspaceSettingsSchema,
            folderSettingsSchema,
            layoutSettingsSchema,
            configDefaultsSchema
        });
    }

    private registerSchemas(schemas: {
        defaultSettingsSchema: IJSONSchema;
        userSettingsSchema: IJSONSchema;
        profileSettingsSchema: IJSONSchema;
        machineSettingsSchema: IJSONSchema;
        workspaceSettingsSchema: IJSONSchema;
        folderSettingsSchema: IJSONSchema;
        layoutSettingsSchema: IJSONSchema;
        configDefaultsSchema: IJSONSchema;
    }): void {
        const jsonRegistry = Registry.as<IJSONContributionRegistry>(JSONExtensions.JSONContribution);
        jsonRegistry.registerSchema(defaultSettingsSchemaId, schemas.defaultSettingsSchema);
        jsonRegistry.registerSchema(userSettingsSchemaId, schemas.userSettingsSchema);
        jsonRegistry.registerSchema(profileSettingsSchemaId, schemas.profileSettingsSchema);
        jsonRegistry.registerSchema(machineSettingsSchemaId, schemas.machineSettingsSchema);
        jsonRegistry.registerSchema(workspaceSettingsSchemaId, schemas.workspaceSettingsSchema);
        jsonRegistry.registerSchema(folderSettingsSchemaId, schemas.folderSettingsSchema);
        jsonRegistry.registerSchema(layoutSettingsSchemaId, schemas.layoutSettingsSchema);
        jsonRegistry.registerSchema(configurationDefaultsSchemaId, schemas.configDefaultsSchema);
    }

    /**
     * Associates the schema of layout settings with the settings file of the active named layout.
     */
    private associateLayoutSettingsSchema(): void {
        const resource = this.configurationService.layoutSettings?.resource;
        this.layoutSettingsSchemaAssociation.value = resource
            ? Registry.as<IJSONContributionRegistry>(JSONExtensions.JSONContribution).registerSchemaAssociation(
                  layoutSettingsSchemaId,
                  resource.toString()
              )
            : undefined;
    }

    private checkAndFilterPropertiesRequiringTrust(
        properties: IStringDictionary<IConfigurationPropertySchema>
    ): IStringDictionary<IConfigurationPropertySchema> {
        if (this.workspaceTrustManagementService.isWorkspaceTrusted()) {
            return properties;
        }

        const result: IStringDictionary<IConfigurationPropertySchema> = {};
        Object.entries(properties).forEach(([key, value]) => {
            if (!value.restricted) {
                result[key] = value;
            }
        });
        return result;
    }

    private filterDefaultOverridableProperties(
        properties: IStringDictionary<IConfigurationPropertySchema>
    ): IStringDictionary<IConfigurationPropertySchema> {
        const result: IStringDictionary<IConfigurationPropertySchema> = {};
        Object.entries(properties).forEach(([key, value]) => {
            if (!value.disallowConfigurationDefault) {
                result[key] = value;
            }
        });
        return result;
    }
}

class ConfigurationDefaultOverridesContribution implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.configurationDefaultOverridesContribution';

    constructor(
        @IExtensionService extensions: IExtensionService,
        @IConfigurationService configuration: WorkspaceService
    ) {
        extensions
            .whenInstalledExtensionsRegistered()
            .then(() => configuration.reloadConfiguration(ConfigurationTarget.DEFAULT))
            .catch(onUnexpectedError);
    }
}

registerWorkbenchContribution2(
    RegisterConfigurationSchemasContribution.ID,
    RegisterConfigurationSchemasContribution,
    WorkbenchPhase.AfterRestored
);
registerWorkbenchContribution2(
    ConfigurationDefaultOverridesContribution.ID,
    ConfigurationDefaultOverridesContribution,
    WorkbenchPhase.BlockRestore
);

const configurationRegistry = Registry.as<IConfigurationRegistry>(Extensions.Configuration);
configurationRegistry.registerConfiguration({
    ...workbenchConfigurationNodeBase,
    properties: {
        [APPLY_ALL_PROFILES_SETTING]: {
            type: 'array',
            description: localize('setting description', 'Configure settings to be applied for all profiles.'),
            default: [],
            scope: ConfigurationScope.APPLICATION,
            additionalProperties: true,
            uniqueItems: true
        }
    }
});
