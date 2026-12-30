/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { setFullscreen } from '@vswork/core/browser/browser.js';
import { detectFullscreen, domContentLoaded, getCookieValue, getWindow } from '@vswork/core/browser/dom.js';
import { IndexedDB } from '@vswork/core/browser/indexedDB.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { asPromise, DeferredPromise, timeout } from '@vswork/core/common/async.js';
import { VSBuffer } from '@vswork/core/common/buffer.js';
import { toLocalISOString } from '@vswork/core/common/date.js';
import { ErrorNoTelemetry, onUnexpectedError, toError } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import { Disposable, DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';
import { connectionTokenCookieName, Schemas } from '@vswork/core/common/network.js';
import { mixin, safeStringify } from '@vswork/core/common/objects.js';
import { mark } from '@vswork/core/common/performance.js';
import { dirname, joinPath } from '@vswork/core/common/resources.js';
import { URI, UriComponents } from '@vswork/core/common/uri.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { Categories } from '@vswork/platform/action/common/actionCommonCategories.js';
import { Action2, MenuId, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IDefaultAccountService } from '@vswork/platform/defaultAccount/common/defaultAccount.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IEncryptionService } from '@vswork/platform/encryption/common/encryptionService.js';
import {
    BrowserResourceService,
    IBrowserResourceService
} from '@vswork/platform/files/browser/browserResourceService.js';
import { HTMLFileSystemProvider } from '@vswork/platform/files/browser/htmlFileSystemProvider.js';
import { IndexedDBFileSystemProvider } from '@vswork/platform/files/browser/indexedDBFileSystemProvider.js';
import { WebFileSystemAccess } from '@vswork/platform/files/browser/webFileSystemAccess.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '@vswork/platform/files/common/inMemoryFilesystemProvider.js';
import { IInstantiationService, ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { ILabelService } from '@vswork/platform/label/common/label.js';
import { ConsoleLogInAutomationLogger } from '@vswork/platform/log/browser/log.js';
import { BufferLogger } from '@vswork/platform/log/common/bufferLog.js';
import { FileLoggerService } from '@vswork/platform/log/common/fileLog.js';
import { ConsoleLogger, getLogLevel, ILogger, ILoggerService, ILogService } from '@vswork/platform/log/common/log.js';
import { LogService } from '@vswork/platform/log/common/logService.js';
import { INotificationService, Severity } from '@vswork/platform/notification/common/notification.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import {
    IFileManagedSettingsService,
    IManagedSettingsService,
    INativeManagedSettingsService,
    NullFileManagedSettingsService,
    NullNativeManagedSettingsService
} from '@vswork/platform/policy/common/copilotManagedSettings.js';
import { IPolicyService } from '@vswork/platform/policy/common/policy.js';
import product from '@vswork/platform/product/common/product.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IProgressService } from '@vswork/platform/progress/common/progress.js';
import { BrowserSocketFactory } from '@vswork/platform/remote/browser/browserSocketFactory.js';
import { RemoteAuthorityResolverService } from '@vswork/platform/remote/browser/remoteAuthorityResolverService.js';
import {
    IRemoteAuthorityResolverService,
    RemoteConnectionType
} from '@vswork/platform/remote/common/remoteAuthorityResolver.js';
import {
    IRemoteSocketFactoryService,
    RemoteSocketFactoryService
} from '@vswork/platform/remote/common/remoteSocketFactoryService.js';
import { IRequestService } from '@vswork/platform/request/common/request.js';
import { ISecretStorageService } from '@vswork/platform/secrets/common/secrets.js';
import { SignService } from '@vswork/platform/sign/browser/signService.js';
import { ISignService } from '@vswork/platform/sign/common/sign.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { DisposableTunnel, TunnelProtocol } from '@vswork/platform/tunnel/common/tunnel.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { UriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentityService.js';
import { BrowserUserDataProfilesService } from '@vswork/platform/userDataProfile/browser/userDataProfile.js';
import { IUserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfile.js';
import { IUserDataSyncStoreManagementService } from '@vswork/platform/userDataSync/common/userDataSync.js';
import { UserDataSyncStoreManagementService } from '@vswork/platform/userDataSync/common/userDataSyncStoreService.js';
import { isFolderToOpen, isWorkspaceToOpen } from '@vswork/platform/window/common/window.js';
import { ICanonicalUriService } from '@vswork/platform/workspace/common/canonicalUri.js';
import {
    IAnyWorkspaceIdentifier,
    isTemporaryWorkspace,
    isWorkspaceIdentifier,
    IWorkspaceContextService,
    UNKNOWN_EMPTY_WINDOW_WORKSPACE
} from '@vswork/platform/workspace/common/workspace.js';
import {
    IWorkspaceTrustEnablementService,
    IWorkspaceTrustManagementService
} from '@vswork/platform/workspace/common/workspaceTrust.js';
import {
    getSingleFolderWorkspaceIdentifier,
    getWorkspaceIdentifier
} from '@vswork/platform/workspaces/common/workspaceIdentifier.js';
import { IStoredWorkspace } from '@vswork/platform/workspaces/common/workspaces.js';

import { DefaultAccountService } from '../services/accounts/browser/defaultAccount.js';
import { WorkspaceService } from '../services/configuration/browser/configurationService.js';
import { IWorkbenchConfigurationService } from '../services/configuration/common/configuration.js';
import { ConfigurationCache } from '../services/configuration/common/configurationCache.js';
import { IEditorService } from '../services/editor/common/editorService.js';
import { EncryptionService } from '../services/encryption/browser/encryptionService.js';
import {
    BrowserWorkbenchEnvironmentService,
    IBrowserWorkbenchEnvironmentService
} from '../services/environment/browser/environmentService.js';
import { IWorkbenchEnvironmentService } from '../services/environment/common/environmentService.js';
import { IHostService } from '../services/host/browser/host.js';
import { IWorkbenchLayoutService } from '../services/layout/browser/layoutService.js';
import { ILifecycleService, WillShutdownEvent } from '../services/lifecycle/common/lifecycle.js';
import { windowLogGroup, windowLogId } from '../services/log/common/logConstants.js';
import { DelayedLogChannel } from '../services/output/common/delayedLogChannel.js';
import { AccountPolicyService, IAccountPolicyGateService } from '../services/policies/common/accountPolicyService.js';
import { BrowserRemoteResourceLoader } from '../services/remote/browser/browserRemoteResourceHandler.js';
import { RemoteAgentService } from '../services/remote/browser/remoteAgentService.js';
import { IRemoteAgentService } from '../services/remote/common/remoteAgentService.js';
import { IRemoteExplorerService } from '../services/remote/common/remoteExplorerService.js';
import { RemoteFileSystemProviderClient } from '../services/remote/common/remoteFileSystemProviderClient.js';
import { TunnelSource } from '../services/remote/common/tunnelModel.js';
import { BrowserRequestService } from '../services/request/browser/requestService.js';
import { BrowserSecretStorageService } from '../services/secrets/browser/secretStorageService.js';
import { BrowserStorageService } from '../services/storage/browser/storageService.js';
import { IEmbedderTerminalService } from '../services/terminal/common/embedderTerminalService.js';
import { ITimerService } from '../services/timer/browser/timerService.js';
import {
    IUserDataInitializationService,
    IUserDataInitializer,
    UserDataInitializationService
} from '../services/userData/browser/userDataInit.js';
import { IUserDataProfileService } from '../services/userDataProfile/common/userDataProfile.js';
import { UserDataProfileService } from '../services/userDataProfile/common/userDataProfileService.js';
import { UserDataSyncInitializer } from '../services/userDataSync/browser/userDataSyncInit.js';
import { IWorkingCopyService } from '../services/workingCopy/common/workingCopyService.js';
import { CanonicalUriService } from '../services/workspaces/common/canonicalUriService.js';
import {
    WorkspaceTrustEnablementService,
    WorkspaceTrustManagementService
} from '../services/workspaces/common/workspaceTrust.js';
import { ITunnel, IWorkbench, IWorkbenchConstructionOptions, IWorkspace } from './web.api.js';
import { BrowserWindow } from './window.js';
import { Workbench } from './workbench.js';

export interface IBrowserMainWorkbench {
    startup(): IInstantiationService;
    readonly onWillShutdown: Event<WillShutdownEvent>;
    readonly onDidShutdown: Event<void>;
}

export class BrowserMain extends Disposable {
    private readonly onWillShutdownDisposables = this._register(new DisposableStore());
    private readonly indexedDBFileSystemProviders: IndexedDBFileSystemProvider[] = [];

    constructor(
        private readonly domElement: HTMLElement,
        private readonly configuration: IWorkbenchConstructionOptions
    ) {
        super();

        this.init();
    }

    private init(): void {
        // Browser config
        setFullscreen(!!detectFullscreen(mainWindow), mainWindow);
    }

    async open(): Promise<IWorkbench> {
        // Init services and wait for DOM to be ready in parallel
        const [services] = await Promise.all([this.initServices(), domContentLoaded(getWindow(this.domElement))]);

        // Create Workbench
        const workbench = this.createWorkbench(this.domElement, services.serviceCollection, services.logService);

        // Listeners
        this.registerListeners(workbench);

        // Startup
        const instantiationService = workbench.startup();

        // Window
        this._register(instantiationService.createInstance(BrowserWindow));

        // Logging
        services.logService.trace('workbench#open with configuration', safeStringify(this.configuration));

        // Return API Facade
        return instantiationService.invokeFunction((accessor) => {
            if (this.configuration.onReady) {
                const workingCopies = accessor.get(IWorkingCopyService);
                this.configuration.onReady(() => workingCopies.hasDirty);
            }
            if (this.configuration.projectsView) {
                const layout = accessor.get(IWorkbenchLayoutService);
                const editors = accessor.get(IEditorService);
                const container = document.createElement('div');
                container.className = 'projects-view';
                layout.mainContainer.append(container);
                this.configuration.projectsView(container);
                const position = () => {
                    container.style.top = `${layout.mainContainerOffset.top}px`;
                };
                const visibility = () => {
                    container.hidden = !!editors.activeEditor;
                };
                position();
                visibility();
                this._register(layout.onDidLayoutMainContainer(position));
                this._register(editors.onDidActiveEditorChange(visibility));
            }
            const commandService = accessor.get(ICommandService);
            const lifecycleService = accessor.get(ILifecycleService);
            const timerService = accessor.get(ITimerService);
            const openerService = accessor.get(IOpenerService);
            const productService = accessor.get(IProductService);
            const progressService = accessor.get(IProgressService);
            const environmentService = accessor.get(IBrowserWorkbenchEnvironmentService);
            const instantiationService = accessor.get(IInstantiationService);
            const remoteExplorerService = accessor.get(IRemoteExplorerService);
            const labelService = accessor.get(ILabelService);
            const embedderTerminalService = accessor.get(IEmbedderTerminalService);
            const remoteAuthorityResolverService = accessor.get(IRemoteAuthorityResolverService);
            const notificationService = accessor.get(INotificationService);

            async function showMessage<T extends string>(
                severity: Severity,
                message: string,
                ...items: T[]
            ): Promise<T | undefined> {
                const choice = new DeferredPromise<T | undefined>();
                const handle = notificationService.prompt(
                    severity,
                    message,
                    items.map((item) => ({ label: item, run: () => choice.complete(item) }))
                );
                const disposable = handle.onDidClose(() => {
                    void choice.complete(undefined);
                    disposable.dispose();
                });
                const result = await choice.p;
                handle.close();
                return result;
            }

            let logger: DelayedLogChannel | undefined = undefined;

            return {
                commands: { executeCommand: (command, ...args) => commandService.executeCommand(command, ...args) },
                env: {
                    getUriScheme(): Promise<string> {
                        return Promise.resolve(productService.urlProtocol);
                    },
                    async retrievePerformanceMarks() {
                        await timerService.whenReady();

                        return timerService.getPerformanceMarks();
                    },
                    async openUri(uri: URI | UriComponents): Promise<boolean> {
                        return openerService.open(URI.isUri(uri) ? uri : URI.from(uri), {});
                    }
                },
                logger: {
                    log: (level, message) => {
                        if (!logger) {
                            logger = instantiationService.createInstance(
                                DelayedLogChannel,
                                'webEmbedder',
                                productService.embedderIdentifier || productService.nameShort,
                                joinPath(dirname(environmentService.logFile), 'webEmbedder.log')
                            );
                        }

                        logger.log(level, message);
                    }
                },
                window: {
                    withProgress: (options, task) => progressService.withProgress(options, task),
                    createTerminal: (options) => asPromise(() => embedderTerminalService.createTerminal(options)),
                    showInformationMessage: (message, ...items) => showMessage(Severity.Info, message, ...items)
                },
                workspace: {
                    didResolveRemoteAuthority: async () => {
                        if (!this.configuration.remoteAuthority) {
                            return;
                        }

                        await remoteAuthorityResolverService.resolveAuthority(this.configuration.remoteAuthority);
                    },
                    openTunnel: async (tunnelOptions) => {
                        const tunnel = await remoteExplorerService.forward(
                            {
                                remote: tunnelOptions.remoteAddress,
                                local: tunnelOptions.localAddressPort,
                                name: tunnelOptions.label,
                                source: {
                                    source: TunnelSource.Extension,
                                    description: labelService.getHostLabel(
                                        Schemas.vscodeRemote,
                                        this.configuration.remoteAuthority
                                    )
                                },
                                elevateIfNeeded: false,
                                privacy: tunnelOptions.privacy
                            },
                            {
                                label: tunnelOptions.label,
                                elevateIfNeeded: undefined,
                                onAutoForward: undefined,
                                requireLocalPort: undefined,
                                protocol:
                                    tunnelOptions.protocol === TunnelProtocol.Https
                                        ? tunnelOptions.protocol
                                        : TunnelProtocol.Http
                            }
                        );

                        if (tunnel === undefined) {
                            throw new ErrorNoTelemetry(
                                `Could not open tunnel to ${tunnelOptions.remoteAddress.host}:${tunnelOptions.remoteAddress.port}.`
                            );
                        }

                        if (typeof tunnel === 'string') {
                            throw new Error(tunnel);
                        }

                        return new (class extends DisposableTunnel implements ITunnel {
                            declare localAddress: string;
                        })({ port: tunnel.tunnelRemotePort, host: tunnel.tunnelRemoteHost }, tunnel.localAddress, () =>
                            tunnel.dispose()
                        );
                    }
                },
                shutdown: () => lifecycleService.shutdown()
            } satisfies IWorkbench;
        });
    }

    protected createWorkbench(
        domElement: HTMLElement,
        serviceCollection: ServiceCollection,
        logService: ILogService
    ): IBrowserMainWorkbench {
        return new Workbench(domElement, undefined, serviceCollection, logService);
    }

    private registerListeners(workbench: IBrowserMainWorkbench): void {
        // Workbench Lifecycle
        this._register(workbench.onWillShutdown(() => this.onWillShutdownDisposables.clear()));
        this._register(workbench.onDidShutdown(() => this.dispose()));
    }

    private async initServices(): Promise<{
        serviceCollection: ServiceCollection;
        configurationService: IWorkbenchConfigurationService;
        logService: ILogService;
    }> {
        const serviceCollection = new ServiceCollection();

        // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
        //
        // NOTE: Please do NOT register services here. Use `registerSingleton()`
        //       from `workbench.common.main.ts` if the service is shared between
        //       desktop and web or `workbench.web.main.ts` if the service
        //       is web only.
        //
        // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!

        const workspace = this.resolveWorkspace();

        // Product
        const productService: IProductService = mixin(
            { _serviceBrand: undefined, ...product },
            this.configuration.productConfiguration
        );
        serviceCollection.set(IProductService, productService);

        // Environment
        const logsPath = URI.file(toLocalISOString(new Date()).replace(/-|:|\.\d+Z$/g, '')).with({
            scheme: 'vscode-log'
        });
        const environmentService = new BrowserWorkbenchEnvironmentService(
            workspace.id,
            logsPath,
            this.configuration,
            productService
        );
        serviceCollection.set(IBrowserWorkbenchEnvironmentService, environmentService);

        // Files
        const fileLogger = new BufferLogger();
        const fileService = this._register(new FileService(fileLogger));
        serviceCollection.set(IFileService, fileService);

        // Logger
        const loggerService = new FileLoggerService(getLogLevel(environmentService), logsPath, fileService);
        serviceCollection.set(ILoggerService, loggerService);

        // Log Service
        const otherLoggers: ILogger[] = [new ConsoleLogger(loggerService.getLogLevel())];
        if (environmentService.isExtensionDevelopment && !!environmentService.extensionTestsLocationURI) {
            otherLoggers.push(new ConsoleLogInAutomationLogger(loggerService.getLogLevel()));
        }
        const logger = loggerService.createLogger(environmentService.logFile, {
            id: windowLogId,
            name: windowLogGroup.name,
            group: windowLogGroup
        });
        const logService = new LogService(logger, otherLoggers);
        serviceCollection.set(ILogService, logService);

        // Set the logger of the fileLogger after the log service is ready.
        // This is to avoid cyclic dependency
        fileLogger.logger = logService;

        // Register File System Providers depending on IndexedDB support
        // Register them early because they are needed for the profiles initialization
        await this.registerIndexedDBFileSystemProviders(
            environmentService,
            fileService,
            logService,
            loggerService,
            logsPath
        );

        if (this.configuration.workspaceFileSystem) {
            this._register(fileService.registerProvider('vswork', this.configuration.workspaceFileSystem));
        }

        const connectionToken = environmentService.options.connectionToken || getCookieValue(connectionTokenCookieName);
        const resourceProvider = this.configuration.remoteResourceProvider;
        const browserResourceService = this._register(
            new BrowserResourceService(
                resourceProvider
                    ? (resourceId, resource) =>
                          URI.parse(document.location.href).with({
                              path: resourceProvider.path,
                              query: new URLSearchParams({ resourceId }).toString(),
                              fragment: resource.fragment
                          })
                    : undefined,
                fileService
            )
        );
        serviceCollection.set(IBrowserResourceService, browserResourceService);
        const remoteResourceLoader = resourceProvider
            ? this._register(new BrowserRemoteResourceLoader(resourceProvider, fileService, browserResourceService))
            : undefined;
        const resourceUriProvider =
            this.configuration.resourceUriProvider ?? remoteResourceLoader?.getResourceUriProvider();
        const remoteAuthorityResolverService = new RemoteAuthorityResolverService(
            !environmentService.expectsResolverExtension,
            connectionToken,
            resourceUriProvider,
            this.configuration.serverBasePath,
            productService,
            logService
        );
        serviceCollection.set(IRemoteAuthorityResolverService, remoteAuthorityResolverService);

        // Signing
        const signService = new SignService(productService);
        serviceCollection.set(ISignService, signService);

        // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
        //
        // NOTE: Please do NOT register services here. Use `registerSingleton()`
        //       from `workbench.common.main.ts` if the service is shared between
        //       desktop and web or `workbench.web.main.ts` if the service
        //       is web only.
        //
        // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!

        // URI Identity
        const uriIdentityService = new UriIdentityService(fileService);
        serviceCollection.set(IUriIdentityService, uriIdentityService);

        // User Data Profiles
        const userDataProfilesService = new BrowserUserDataProfilesService(
            environmentService,
            fileService,
            uriIdentityService,
            logService
        );
        serviceCollection.set(IUserDataProfilesService, userDataProfilesService);

        const userDataProfileService = new UserDataProfileService(userDataProfilesService.defaultProfile);
        serviceCollection.set(IUserDataProfileService, userDataProfileService);

        // Remote Agent
        const remoteSocketFactoryService = new RemoteSocketFactoryService(!!this.configuration.webSocketFactory);
        remoteSocketFactoryService.register(
            RemoteConnectionType.WebSocket,
            new BrowserSocketFactory(this.configuration.webSocketFactory)
        );
        serviceCollection.set(IRemoteSocketFactoryService, remoteSocketFactoryService);
        const remoteAgentService = this._register(
            new RemoteAgentService(
                remoteSocketFactoryService,
                userDataProfileService,
                environmentService,
                productService,
                remoteAuthorityResolverService,
                signService,
                logService
            )
        );
        serviceCollection.set(IRemoteAgentService, remoteAgentService);
        this._register(RemoteFileSystemProviderClient.register(remoteAgentService, fileService, logService));

        // Default Account
        const defaultAccountService = this._register(new DefaultAccountService());
        serviceCollection.set(IDefaultAccountService, defaultAccountService);

        // Policies
        const nativeManagedSettings = new NullNativeManagedSettingsService();
        const fileManagedSettings = new NullFileManagedSettingsService();
        serviceCollection.set(INativeManagedSettingsService, nativeManagedSettings);
        serviceCollection.set(IFileManagedSettingsService, fileManagedSettings);
        const policyService = new AccountPolicyService(logService, defaultAccountService);
        serviceCollection.set(IPolicyService, policyService);
        serviceCollection.set(IAccountPolicyGateService, policyService);
        serviceCollection.set(IManagedSettingsService, policyService);

        const configurationService = await this.createWorkspaceAndDependentServices(
            serviceCollection,
            workspace,
            environmentService,
            userDataProfileService,
            userDataProfilesService,
            fileService,
            remoteAgentService,
            uriIdentityService,
            policyService,
            logService,
            loggerService,
            remoteAuthorityResolverService,
            productService
        );

        return { serviceCollection, configurationService, logService };
    }

    private async createWorkspaceAndDependentServices(
        serviceCollection: ServiceCollection,
        workspace: IAnyWorkspaceIdentifier,
        environmentService: IBrowserWorkbenchEnvironmentService,
        userDataProfileService: IUserDataProfileService,
        userDataProfilesService: BrowserUserDataProfilesService,
        fileService: FileService,
        remoteAgentService: IRemoteAgentService,
        uriIdentityService: IUriIdentityService,
        policyService: IPolicyService,
        logService: ILogService,
        loggerService: ILoggerService,
        remoteAuthorityResolverService: IRemoteAuthorityResolverService,
        productService: IProductService
    ): Promise<IWorkbenchConfigurationService> {
        const { configurationService, storageService } = await this.createWorkspaceConfigAndStorageServices(
            serviceCollection,
            workspace,
            environmentService,
            userDataProfileService,
            userDataProfilesService,
            fileService,
            remoteAgentService,
            uriIdentityService,
            policyService,
            logService,
            remoteAuthorityResolverService
        );

        // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
        //
        // NOTE: Please do NOT register services here. Use `registerSingleton()`
        //       from `workbench.common.main.ts` if the service is shared between
        //       desktop and web or `workbench.web.main.ts` if the service
        //       is web only.
        //
        // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!

        // Request Service
        const requestService = new BrowserRequestService(remoteAgentService, configurationService, loggerService);
        serviceCollection.set(IRequestService, requestService);

        // Userdata Sync Store Management Service
        const userDataSyncStoreManagementService = new UserDataSyncStoreManagementService(
            productService,
            configurationService,
            storageService
        );
        serviceCollection.set(IUserDataSyncStoreManagementService, userDataSyncStoreManagementService);

        // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
        //
        // NOTE: Please do NOT register services here. Use `registerSingleton()`
        //       from `workbench.common.main.ts` if the service is shared between
        //       desktop and web or `workbench.web.main.ts` if the service
        //       is web only.
        //
        // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!

        const encryptionService = new EncryptionService();
        serviceCollection.set(IEncryptionService, encryptionService);
        const secretStorageService = new BrowserSecretStorageService(
            storageService,
            encryptionService,
            environmentService,
            logService
        );
        serviceCollection.set(ISecretStorageService, secretStorageService);

        // Userdata Initialize Service
        const userDataInitializers: IUserDataInitializer[] = [];
        userDataInitializers.push(
            new UserDataSyncInitializer(
                environmentService,
                secretStorageService,
                userDataSyncStoreManagementService,
                fileService,
                userDataProfilesService,
                storageService,
                productService,
                requestService,
                logService,
                uriIdentityService
            )
        );
        const userDataInitializationService = new UserDataInitializationService(userDataInitializers);
        serviceCollection.set(IUserDataInitializationService, userDataInitializationService);

        try {
            await Promise.race([
                // Do not block more than 5s
                timeout(5000),
                this.initializeUserData(userDataInitializationService, configurationService)
            ]);
        } catch (error) {
            logService.error(toError(error));
        }

        return configurationService;
    }

    /**
     * Creates and registers workspace, configuration, storage, canonical URI, and trust services.
     * Overrides must also register the canonical URI and workspace trust services.
     */
    protected async createWorkspaceConfigAndStorageServices(
        serviceCollection: ServiceCollection,
        workspace: IAnyWorkspaceIdentifier,
        environmentService: IBrowserWorkbenchEnvironmentService,
        userDataProfileService: IUserDataProfileService,
        userDataProfilesService: BrowserUserDataProfilesService,
        fileService: FileService,
        remoteAgentService: IRemoteAgentService,
        uriIdentityService: IUriIdentityService,
        policyService: IPolicyService,
        logService: ILogService,
        remoteAuthorityResolverService: IRemoteAuthorityResolverService
    ): Promise<{ configurationService: IWorkbenchConfigurationService; storageService: IStorageService }> {
        const [configurationService, storageService] = await Promise.all([
            this.createWorkspaceService(
                workspace,
                environmentService,
                userDataProfileService,
                userDataProfilesService,
                fileService,
                remoteAgentService,
                uriIdentityService,
                policyService,
                logService
            ).then((service) => {
                serviceCollection.set(IWorkspaceContextService, service);
                serviceCollection.set(IWorkbenchConfigurationService, service);
                return service;
            }),
            this.createStorageService(workspace, logService, userDataProfileService).then((service) => {
                serviceCollection.set(IStorageService, service);
                return service;
            })
        ]);

        // Workspace Trust Service
        const canonicalUriService = this._register(new CanonicalUriService());
        serviceCollection.set(ICanonicalUriService, canonicalUriService);

        const workspaceTrustEnablementService = new WorkspaceTrustEnablementService(
            configurationService,
            environmentService
        );
        serviceCollection.set(IWorkspaceTrustEnablementService, workspaceTrustEnablementService);

        const workspaceTrustManagementService = new WorkspaceTrustManagementService(
            configurationService,
            remoteAuthorityResolverService,
            storageService,
            uriIdentityService,
            environmentService,
            configurationService,
            workspaceTrustEnablementService,
            fileService,
            canonicalUriService,
            logService
        );
        serviceCollection.set(IWorkspaceTrustManagementService, workspaceTrustManagementService);

        // Update workspace trust so that configuration is updated accordingly
        configurationService.updateWorkspaceTrust(workspaceTrustManagementService.isWorkspaceTrusted());
        this._register(
            workspaceTrustManagementService.onDidChangeTrust(() =>
                configurationService.updateWorkspaceTrust(workspaceTrustManagementService.isWorkspaceTrusted())
            )
        );

        return { configurationService, storageService };
    }

    private async initializeUserData(
        userDataInitializationService: UserDataInitializationService,
        configurationService: IWorkbenchConfigurationService
    ) {
        if (await userDataInitializationService.requiresInitialization()) {
            mark('code/willInitRequiredUserData');

            // Initialize required resources - settings & global state
            await userDataInitializationService.initializeRequiredResources();

            // Important: Reload only local user configuration after initializing
            // Reloading complete configuration blocks workbench until remote configuration is loaded.
            if (configurationService instanceof WorkspaceService) {
                await configurationService.reloadLocalUserConfiguration();
            }

            mark('code/didInitRequiredUserData');
        }
    }

    private async registerIndexedDBFileSystemProviders(
        environmentService: IWorkbenchEnvironmentService,
        fileService: IFileService,
        logService: ILogService,
        loggerService: ILoggerService,
        logsPath: URI
    ): Promise<void> {
        // IndexedDB is used for logging and user data
        let indexedDB: IndexedDB | undefined;
        const userDataStore = 'vscode-userdata-store';
        const logsStore = 'vscode-logs-store';
        const handlesStore = 'vscode-filehandles-store';
        try {
            indexedDB = await IndexedDB.create('vscode-web-db', 3, [userDataStore, logsStore, handlesStore]);

            // Close onWillShutdown
            this.onWillShutdownDisposables.add(toDisposable(() => indexedDB?.close()));
        } catch (error) {
            logService.error('Error while creating IndexedDB', error);
        }

        // Logger
        if (indexedDB) {
            const logFileSystemProvider = new IndexedDBFileSystemProvider(logsPath.scheme, indexedDB, logsStore, false);
            this.indexedDBFileSystemProviders.push(logFileSystemProvider);
            fileService.registerProvider(logsPath.scheme, logFileSystemProvider);
        } else {
            fileService.registerProvider(logsPath.scheme, new InMemoryFileSystemProvider());
        }

        // User data
        let userDataProvider;
        if (indexedDB) {
            userDataProvider = new IndexedDBFileSystemProvider(Schemas.vscodeUserData, indexedDB, userDataStore, true);
            this.indexedDBFileSystemProviders.push(userDataProvider);
            this.registerDeveloperActions(userDataProvider);
        } else {
            logService.info('Using in-memory user data provider');
            userDataProvider = new InMemoryFileSystemProvider();
        }
        fileService.registerProvider(Schemas.vscodeUserData, userDataProvider);

        // Local file access (if supported by browser)
        const folder = this.configuration.localFolder;
        const workspace = this.configuration.workspaceProvider?.workspace;
        const folderUri = workspace && isFolderToOpen(workspace) ? workspace.folderUri : undefined;
        if (Array.isArray(folder)) {
            const provider = this._register(new InMemoryFileSystemProvider());
            fileService.registerProvider('snapshot', provider);
            for (const file of folder) {
                const resource = URI.from({ scheme: 'snapshot', authority: folderUri?.authority, path: '/' + file.webkitRelativePath });
                await fileService.writeFile(resource, VSBuffer.wrap(new Uint8Array(await file.arrayBuffer())));
            }
            provider.setReadOnly(true);
        } else if (WebFileSystemAccess.supported(mainWindow)) {
            const provider = new HTMLFileSystemProvider(indexedDB, handlesStore, logService);
            if (folder) {
                await provider.registerDirectoryHandle(folder, folderUri?.path);
            }
            fileService.registerProvider(Schemas.file, provider);
        }

        // In-memory
        fileService.registerProvider(Schemas.tmp, new InMemoryFileSystemProvider());
    }

    private registerDeveloperActions(provider: IndexedDBFileSystemProvider): void {
        this._register(
            registerAction2(
                class ResetUserDataAction extends Action2 {
                    constructor() {
                        super({
                            id: 'workbench.action.resetUserData',
                            title: localize2('reset', 'Reset User Data'),
                            category: Categories.Developer,
                            menu: { id: MenuId.CommandPalette }
                        });
                    }

                    async run(accessor: ServicesAccessor): Promise<void> {
                        const dialogService = accessor.get(IDialogService);
                        const hostService = accessor.get(IHostService);
                        const storageService = accessor.get(IStorageService);
                        const logService = accessor.get(ILogService);
                        const result = await dialogService.confirm({
                            message: localize(
                                'reset user data message',
                                'Would you like to reset your data (settings, keybindings, extensions and UI State) and reload?'
                            )
                        });

                        if (result.confirmed) {
                            try {
                                await provider?.reset();
                                if (storageService instanceof BrowserStorageService) {
                                    await storageService.clear();
                                }
                            } catch (error) {
                                logService.error(toError(error));
                                throw error;
                            }
                        }

                        hostService.reload()?.catch(onUnexpectedError);
                    }
                }
            )
        );
    }

    protected async createStorageService(
        workspace: IAnyWorkspaceIdentifier,
        logService: ILogService,
        userDataProfileService: IUserDataProfileService
    ): Promise<IStorageService> {
        const storageService = new BrowserStorageService(workspace, userDataProfileService, logService);

        try {
            await storageService.initialize();

            // Register to close on shutdown
            this.onWillShutdownDisposables.add(toDisposable(() => storageService.close()));

            return storageService;
        } catch (error) {
            onUnexpectedError(error);
            logService.error(toError(error));

            return storageService;
        }
    }

    private async createWorkspaceService(
        workspace: IAnyWorkspaceIdentifier,
        environmentService: IBrowserWorkbenchEnvironmentService,
        userDataProfileService: IUserDataProfileService,
        userDataProfilesService: IUserDataProfilesService,
        fileService: FileService,
        remoteAgentService: IRemoteAgentService,
        uriIdentityService: IUriIdentityService,
        policyService: IPolicyService,
        logService: ILogService
    ): Promise<WorkspaceService> {
        // Temporary workspaces do not exist on startup because they are
        // just in memory. As such, detect this case and eagerly create
        // the workspace file empty so that it is a valid workspace.

        if (isWorkspaceIdentifier(workspace) && isTemporaryWorkspace(workspace.configPath)) {
            try {
                const emptyWorkspace: IStoredWorkspace = { folders: [] };
                await fileService.createFile(
                    workspace.configPath,
                    VSBuffer.fromString(JSON.stringify(emptyWorkspace, null, '\t')),
                    { overwrite: false }
                );
            } catch {
                // ignore if workspace file already exists
            }
        }

        const configurationCache = new ConfigurationCache(
            [Schemas.file, Schemas.vscodeUserData, Schemas.tmp] /* Cache all non native resources */,
            environmentService,
            fileService
        );
        const workspaceService = new WorkspaceService(
            { remoteAuthority: this.configuration.remoteAuthority, configurationCache },
            environmentService,
            userDataProfileService,
            userDataProfilesService,
            fileService,
            remoteAgentService,
            uriIdentityService,
            logService,
            policyService
        );

        try {
            await workspaceService.initialize(workspace);

            return workspaceService;
        } catch (error) {
            onUnexpectedError(error);
            logService.error(toError(error));

            return workspaceService;
        }
    }

    private resolveWorkspace(): IAnyWorkspaceIdentifier {
        let workspace: IWorkspace | undefined = undefined;
        if (this.configuration.workspaceProvider) {
            workspace = this.configuration.workspaceProvider.workspace;
        }

        // Multi-root workspace
        if (workspace && isWorkspaceToOpen(workspace)) {
            return getWorkspaceIdentifier(workspace.workspaceUri);
        }

        // Single-folder workspace
        if (workspace && isFolderToOpen(workspace)) {
            return getSingleFolderWorkspaceIdentifier(workspace.folderUri);
        }

        // Empty window workspace
        return UNKNOWN_EMPTY_WINDOW_WORKSPACE;
    }
}
