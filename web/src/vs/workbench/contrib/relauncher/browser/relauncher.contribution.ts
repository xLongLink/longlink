/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { RunOnceScheduler } from '@vswork/core/common/async.js';
import { handleAsync, onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable, dispose, IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { isLinux, isMacintosh, isNative } from '@vswork/core/common/platform.js';
import { isEqual } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import {
    ConfigurationTarget,
    IConfigurationChangeEvent,
    IConfigurationService
} from '@vswork/platform/configuration/common/configuration.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import {
    IUserDataSyncEnablementService,
    IUserDataSyncService,
    SyncStatus
} from '@vswork/platform/userDataSync/common/userDataSync.js';
import {
    IWindowsConfiguration,
    IWindowSettings,
    MenuSettings,
    MenuStyleConfiguration,
    TitleBarSetting,
    TitlebarStyle
} from '@vswork/platform/window/common/window.js';
import {
    IWorkspaceContextService,
    WorkbenchMode,
    WorkbenchState
} from '@vswork/platform/workspace/common/workspace.js';

import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@/vs/workbench/common/contributions.js';
import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { IExtensionService } from '@/vs/workbench/services/extensions/common/extensions.js';
import { IHostService } from '@/vs/workbench/services/host/browser/host.js';
import { IUserDataSyncWorkbenchService } from '@/vs/workbench/services/userDataSync/common/userDataSync.js';

interface IConfiguration extends IWindowsConfiguration {
    debug?: { console?: { wordWrap?: boolean } };
    editor?: { accessibilitySupport?: 'on' | 'off' | 'auto' };
    window: IWindowSettings;
    telemetry?: { feedback?: { enabled?: boolean } };
    _extensionsGallery?: { enablePPE?: boolean };
    accessibility?: { verbosity?: { debug?: boolean } };
}

export class SettingsChangeRelauncher extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.settingsChangeRelauncher';

    private static SETTINGS = [
        TitleBarSetting.TITLE_BAR_STYLE,
        MenuSettings.MenuStyle,
        'window.nativeTabs',
        'window.nativeFullScreen',
        'window.clickThroughInactive',
        'window.controlsStyle',
        'editor.accessibilitySupport',
        '_extensionsGallery.enablePPE',
        'accessibility.verbosity.debug',
        'telemetry.feedback.enabled'
    ];

    private readonly titleBarStyle = new ChangeObserver<TitlebarStyle>('string');
    private readonly menuStyle = new ChangeObserver<MenuStyleConfiguration>('string');
    private readonly nativeTabs = new ChangeObserver('boolean');
    private readonly nativeFullScreen = new ChangeObserver('boolean');
    private readonly clickThroughInactive = new ChangeObserver('boolean');
    private readonly controlsStyle = new ChangeObserver('string');
    private accessibilitySupport: 'on' | 'off' | 'auto' | undefined;
    private readonly enablePPEExtensionsGallery = new ChangeObserver('boolean');
    private readonly accessibilityVerbosityDebug = new ChangeObserver('boolean');
    private readonly telemetryFeedbackEnabled = new ChangeObserver('boolean');

    constructor(
        @IHostService private readonly hostService: IHostService,
        @IConfigurationService
        private readonly configurationService: IConfigurationService,
        @IUserDataSyncService
        private readonly userDataSyncService: IUserDataSyncService,
        @IUserDataSyncEnablementService
        private readonly userDataSyncEnablementService: IUserDataSyncEnablementService,
        @IUserDataSyncWorkbenchService
        userDataSyncWorkbenchService: IUserDataSyncWorkbenchService,
        @IProductService private readonly productService: IProductService,
        @IDialogService private readonly dialogService: IDialogService
    ) {
        super();

        this.update(false);
        this._register(this.configurationService.onDidChangeConfiguration((e) => this.onConfigurationChange(e)));
        this._register(userDataSyncWorkbenchService.onDidTurnOnSync((_e) => this.update(true)));
    }

    private onConfigurationChange(e: IConfigurationChangeEvent): void {
        if (e && !SettingsChangeRelauncher.SETTINGS.some((key) => e.affectsConfiguration(key))) {
            return;
        }

        // Skip if turning on sync is in progress
        if (this.isTurningOnSyncInProgress()) {
            return;
        }

        this.update(e.source !== ConfigurationTarget.DEFAULT /* do not ask to relaunch if defaults changed */);
    }

    private isTurningOnSyncInProgress(): boolean {
        return (
            !this.userDataSyncEnablementService.isEnabled() && this.userDataSyncService.status === SyncStatus.Syncing
        );
    }

    private update(askToRelaunch: boolean): void {
        let changed = false;

        function processChanged(didChange: boolean) {
            changed = changed || didChange;
        }

        const config = this.configurationService.getValue<IConfiguration>();
        if (isNative) {
            // Titlebar style
            processChanged(
                (config.window.titleBarStyle === TitlebarStyle.NATIVE ||
                    config.window.titleBarStyle === TitlebarStyle.CUSTOM) &&
                    this.titleBarStyle.handleChange(config.window?.titleBarStyle)
            );

            // Windows/Linux: Menu style
            processChanged(!isMacintosh && this.menuStyle.handleChange(config.window?.menuStyle));

            // macOS: Native tabs
            processChanged(isMacintosh && this.nativeTabs.handleChange(config.window?.nativeTabs));

            // macOS: Native fullscreen
            processChanged(isMacintosh && this.nativeFullScreen.handleChange(config.window?.nativeFullScreen));

            // macOS: Click through (accept first mouse)
            processChanged(isMacintosh && this.clickThroughInactive.handleChange(config.window?.clickThroughInactive));

            // Windows/Linux: Window controls style
            processChanged(!isMacintosh && this.controlsStyle.handleChange(config.window?.controlsStyle));

            // On linux turning on accessibility support will also pass this flag to the chrome renderer, thus a restart is required
            if (
                isLinux &&
                typeof config.editor?.accessibilitySupport === 'string' &&
                config.editor.accessibilitySupport !== this.accessibilitySupport
            ) {
                this.accessibilitySupport = config.editor.accessibilitySupport;
                if (this.accessibilitySupport === 'on') {
                    changed = true;
                }
            }

            // Debug accessibility verbosity
            processChanged(this.accessibilityVerbosityDebug.handleChange(config?.accessibility?.verbosity?.debug));
        }

        // Profiles
        processChanged(
            this.productService.quality !== 'stable' &&
                this.enablePPEExtensionsGallery.handleChange(config._extensionsGallery?.enablePPE)
        );

        // Enable Feedback
        processChanged(this.telemetryFeedbackEnabled.handleChange(config.telemetry?.feedback?.enabled));

        if (askToRelaunch && changed && this.hostService.hasFocus) {
            this.doConfirm(
                isNative
                    ? localize(
                          'relaunchSettingMessage',
                          'A setting has changed that requires a restart to take effect.'
                      )
                    : localize(
                          'relaunchSettingMessageWeb',
                          'A setting has changed that requires a reload to take effect.'
                      ),
                isNative
                    ? localize(
                          'relaunchSettingDetail',
                          'Press the restart button to restart {0} and enable the setting.',
                          this.productService.nameLong
                      )
                    : localize(
                          'relaunchSettingDetailWeb',
                          'Press the reload button to reload {0} and enable the setting.',
                          this.productService.nameLong
                      ),
                isNative
                    ? localize({ key: 'restart', comment: ['&& denotes a mnemonic'] }, '&&Restart')
                    : localize({ key: 'restartWeb', comment: ['&& denotes a mnemonic'] }, '&&Reload'),
                handleAsync(() => this.hostService.restart())
            )?.catch(onUnexpectedError);
        }
    }

    private async doConfirm(
        message: string,
        detail: string,
        primaryButton: string,
        confirmedFn: () => void
    ): Promise<void> {
        const { confirmed } = await this.dialogService.confirm({ message, detail, primaryButton });
        if (confirmed) {
            confirmedFn();
        }
    }
}

interface TypeNameToType {
    readonly boolean: boolean;
    readonly string: string;
}

class ChangeObserver<T> {
    static create<TTypeName extends 'boolean' | 'string'>(
        typeName: TTypeName
    ): ChangeObserver<TypeNameToType[TTypeName]> {
        return new ChangeObserver(typeName);
    }

    constructor(private readonly typeName: string) {}

    private lastValue: T | undefined = undefined;

    /**
     * Returns if there was a change compared to the last value
     */
    handleChange(value: T | undefined): boolean {
        if (typeof value === this.typeName && value !== this.lastValue) {
            this.lastValue = value;
            return true;
        }

        return false;
    }
}

export class WorkspaceChangeExtHostRelauncher extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.workspaceChangeExtHostRelauncher';

    private firstFolderResource?: URI;
    private extensionHostRestarter: RunOnceScheduler;

    private onDidChangeWorkspaceFoldersUnbind: IDisposable | undefined;

    constructor(
        @IWorkspaceContextService
        private readonly contextService: IWorkspaceContextService,
        @IExtensionService extensionService: IExtensionService,
        @IHostService hostService: IHostService,
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService
    ) {
        super();

        this.extensionHostRestarter = this._register(
            new RunOnceScheduler(async () => {
                if (environmentService.extensionTestsLocationURI) {
                    return; // no restart when in tests: see https://github.com/microsoft/vscode/issues/66936
                }

                if (environmentService.isSessionsWindow) {
                    return; // no restart for sessions window
                }

                if (this.contextService.getWorkbenchMode() === WorkbenchMode.Agents) {
                    return; // no restart while the folders follow the focused session in Agents mode
                }

                if (environmentService.remoteAuthority) {
                    hostService.reload()?.catch(onUnexpectedError); // TODO@aeschli, workaround
                } else if (isNative) {
                    const stopped = await extensionService.stopExtensionHosts(
                        localize('restartExtensionHost.reason', 'Changing workspace folders')
                    );
                    if (stopped) {
                        extensionService.startExtensionHosts()?.catch(onUnexpectedError);
                    }
                }
            }, 10)
        );

        this.contextService
            .getCompleteWorkspace()
            .then((workspace) => {
                this.firstFolderResource = workspace.folders.length > 0 ? workspace.folders[0].uri : undefined;
                this.handleWorkbenchState();
                this._register(
                    this.contextService.onDidChangeWorkbenchState(() => setTimeout(() => this.handleWorkbenchState()))
                );
            })
            .catch(onUnexpectedError);

        this._register(
            toDisposable(() => {
                this.onDidChangeWorkspaceFoldersUnbind?.dispose();
            })
        );
    }

    private handleWorkbenchState(): void {
        // React to folder changes when we are in workspace state
        if (this.contextService.getWorkbenchState() === WorkbenchState.WORKSPACE) {
            // Update our known first folder path if we entered workspace
            // Keep the window's own first folder while in Agents mode, whose folders follow the focused session
            if (this.contextService.getWorkbenchMode() === WorkbenchMode.Editor) {
                const workspace = this.contextService.getWorkspace();
                this.firstFolderResource = workspace.folders.length > 0 ? workspace.folders[0].uri : undefined;
            }

            // Install workspace folder listener
            if (!this.onDidChangeWorkspaceFoldersUnbind) {
                this.onDidChangeWorkspaceFoldersUnbind = this.contextService.onDidChangeWorkspaceFolders(() =>
                    this.onDidChangeWorkspaceFolders()
                );
            }
        }

        // Ignore the workspace folder changes in EMPTY or FOLDER state
        else {
            dispose(this.onDidChangeWorkspaceFoldersUnbind);
            this.onDidChangeWorkspaceFoldersUnbind = undefined;
        }
    }

    private onDidChangeWorkspaceFolders(): void {
        const workspace = this.contextService.getWorkspace();

        // Restart extension host if first root folder changed (impact on deprecated workspace.rootPath API)
        const newFirstFolderResource = workspace.folders.length > 0 ? workspace.folders[0].uri : undefined;
        // Agents mode mounts the focused session's folders, and leaving it gives the window its own folders back:
        // neither restarts the extension host
        if (this.contextService.getWorkbenchMode() === WorkbenchMode.Agents) {
            return;
        }

        if (!isEqual(this.firstFolderResource, newFirstFolderResource)) {
            this.firstFolderResource = newFirstFolderResource;

            // Leaving Agents mode in an empty window drops the session's folders (the window is EMPTY again by then)
            if (this.contextService.getWorkbenchState() !== WorkbenchState.WORKSPACE) {
                return;
            }

            this.extensionHostRestarter.schedule(); // buffer calls to extension host restart
        }
    }
}

registerWorkbenchContribution2(SettingsChangeRelauncher.ID, SettingsChangeRelauncher, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(
    WorkspaceChangeExtHostRelauncher.ID,
    WorkspaceChangeExtHostRelauncher,
    WorkbenchPhase.AfterRestored
);
