/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// #######################################################################
// ###                                                                 ###
// ### !!! PLEASE ADD COMMON IMPORTS INTO WORKBENCH.COMMON.MAIN.TS !!! ###
// ###                                                                 ###
// #######################################################################

//#region --- workbench common

import '@/vs/workbench/workbench.common.main.js';

//#endregion

//#region --- workbench parts

import '@/vs/workbench/browser/parts/dialogs/dialog.web.contribution.js';

//#endregion

//#region --- workbench (web main)

import '@/vs/workbench/browser/web.main.js';

//#endregion

//#region --- workbench services

import '@/vs/workbench/services/integrity/browser/integrityService.js';
import '@/vs/workbench/services/search/browser/searchService.js';
import '@/vs/workbench/services/textfile/browser/browserTextFileService.js';
import '@/vs/workbench/services/keybinding/browser/keyboardLayoutService.js';
import '@/vs/workbench/services/extensions/browser/extensionService.js';
import '@/vs/workbench/services/extensions/browser/extensionLockService.js';
import '@/vs/workbench/services/extensionManagement/browser/extensionsProfileScannerService.js';
import '@/vs/workbench/services/extensions/browser/extensionsScannerService.js';
import '@/vs/workbench/services/extensionManagement/common/extensionManagementServerService.js';
import '@/vs/workbench/services/url/browser/urlService.js';
import '@/vs/workbench/services/update/browser/updateService.js';
import '@/vs/workbench/services/workspaces/browser/workspacesService.js';
import '@/vs/workbench/services/workspaces/browser/workspaceEditingService.js';
import '@/vs/workbench/services/dialogs/browser/fileDialogService.js';
import '@/vs/workbench/services/host/browser/browserHostService.js';
import '@vswork/platform/meteredConnection/browser/meteredConnectionService.js';
import '@/vs/workbench/services/lifecycle/browser/lifecycleService.js';
import '@/vs/workbench/services/clipboard/browser/clipboardService.js';
import '@/vs/workbench/services/localization/browser/localeService.js';
import '@/vs/workbench/services/path/browser/pathService.js';
import '@/vs/workbench/services/themes/browser/browserHostColorSchemeService.js';
import '@/vs/workbench/services/encryption/browser/encryptionService.js';
import '@/vs/workbench/services/imageResize/browser/imageResizeService.js';
import '@/vs/workbench/services/secrets/browser/secretStorageService.js';
import '@/vs/workbench/services/workingCopy/browser/workingCopyBackupService.js';
import '@/vs/workbench/services/tunnel/browser/tunnelService.js';
import '@/vs/workbench/services/files/browser/elevatedFileService.js';
import '@/vs/workbench/services/workingCopy/browser/workingCopyHistoryService.js';
import '@/vs/workbench/services/userDataSync/browser/webUserDataSyncEnablementService.js';
import '@/vs/workbench/services/userDataProfile/browser/userDataProfileStorageService.js';
import '@/vs/workbench/services/configurationResolver/browser/configurationResolverService.js';
import '@vswork/platform/extensionResourceLoader/browser/extensionResourceLoaderService.js';
import '@/vs/workbench/services/auxiliaryWindow/browser/auxiliaryWindowService.js';
import '@/vs/workbench/services/power/browser/powerService.js';

import { AccessibilityService } from '@vswork/platform/accessibility/browser/accessibilityService.js';
import { IAccessibilityService } from '@vswork/platform/accessibility/common/accessibility.js';
import { ContextMenuService } from '@vswork/platform/contextview/browser/contextMenuService.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { IDiagnosticsService, NullDiagnosticsService } from '@vswork/platform/diagnostics/common/diagnostics.js';
import { IExtensionTipsService } from '@vswork/platform/extensionManagement/common/extensionManagement.js';
import { ExtensionTipsService } from '@vswork/platform/extensionManagement/common/extensionTipsService.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { WebLanguagePacksService } from '@vswork/platform/languagePacks/browser/languagePacks.js';
import { ILanguagePackService } from '@vswork/platform/languagePacks/common/languagePacks.js';
import { ICustomEndpointTelemetryService, ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import {
    NullEndpointTelemetryService,
    NullTelemetryServiceShape
} from '@vswork/platform/telemetry/common/telemetryUtils.js';
import { UserDataAutoSyncService } from '@vswork/platform/userDataSync/common/userDataAutoSyncService.js';
import {
    IUserDataAutoSyncService,
    IUserDataSyncLocalStoreService,
    IUserDataSyncResourceProviderService,
    IUserDataSyncService,
    IUserDataSyncStoreService
} from '@vswork/platform/userDataSync/common/userDataSync.js';
import {
    IUserDataSyncAccountService,
    UserDataSyncAccountService
} from '@vswork/platform/userDataSync/common/userDataSyncAccount.js';
import { UserDataSyncLocalStoreService } from '@vswork/platform/userDataSync/common/userDataSyncLocalStoreService.js';
import {
    IUserDataSyncMachinesService,
    UserDataSyncMachinesService
} from '@vswork/platform/userDataSync/common/userDataSyncMachines.js';
import { UserDataSyncResourceProviderService } from '@vswork/platform/userDataSync/common/userDataSyncResourceProvider.js';
import { UserDataSyncService } from '@vswork/platform/userDataSync/common/userDataSyncService.js';
import { UserDataSyncStoreService } from '@vswork/platform/userDataSync/common/userDataSyncStoreService.js';
import {
    ISharedWebContentExtractorService,
    IWebContentExtractorService,
    NullSharedWebContentExtractorService,
    NullWebContentExtractorService
} from '@vswork/platform/webContentExtractor/common/webContentExtractor.js';

import { BrowserTitleService } from '@/vs/workbench/browser/parts/titlebar/titlebarPart.js';
import { IWorkbenchExtensionManagementService } from '@/vs/workbench/services/extensionManagement/common/extensionManagement.js';
import { ExtensionManagementService } from '@/vs/workbench/services/extensionManagement/common/extensionManagementService.js';
import { ITimerService, TimerService } from '@/vs/workbench/services/timer/browser/timerService.js';
import { ITitleService } from '@/vs/workbench/services/title/browser/titleService.js';

registerSingleton(IWorkbenchExtensionManagementService, ExtensionManagementService, InstantiationType.Delayed);
registerSingleton(IAccessibilityService, AccessibilityService, InstantiationType.Delayed);
registerSingleton(IContextMenuService, ContextMenuService, InstantiationType.Delayed);
registerSingleton(IUserDataSyncStoreService, UserDataSyncStoreService, InstantiationType.Delayed);
registerSingleton(IUserDataSyncMachinesService, UserDataSyncMachinesService, InstantiationType.Delayed);
registerSingleton(IUserDataSyncLocalStoreService, UserDataSyncLocalStoreService, InstantiationType.Delayed);
registerSingleton(IUserDataSyncAccountService, UserDataSyncAccountService, InstantiationType.Delayed);
registerSingleton(IUserDataSyncService, UserDataSyncService, InstantiationType.Delayed);
registerSingleton(IUserDataSyncResourceProviderService, UserDataSyncResourceProviderService, InstantiationType.Delayed);
registerSingleton(
    IUserDataAutoSyncService,
    UserDataAutoSyncService,
    InstantiationType.Eager /* Eager to start auto sync */
);
registerSingleton(ITitleService, BrowserTitleService, InstantiationType.Eager);
registerSingleton(IExtensionTipsService, ExtensionTipsService, InstantiationType.Delayed);
registerSingleton(ITimerService, TimerService, InstantiationType.Delayed);
registerSingleton(ITelemetryService, NullTelemetryServiceShape, InstantiationType.Delayed);
registerSingleton(ICustomEndpointTelemetryService, NullEndpointTelemetryService, InstantiationType.Delayed);
registerSingleton(IDiagnosticsService, NullDiagnosticsService, InstantiationType.Delayed);
registerSingleton(ILanguagePackService, WebLanguagePacksService, InstantiationType.Delayed);
registerSingleton(IWebContentExtractorService, NullWebContentExtractorService, InstantiationType.Delayed);
registerSingleton(ISharedWebContentExtractorService, NullSharedWebContentExtractorService, InstantiationType.Delayed);

//#endregion

//#region --- workbench contributions

// Logs
import '@/vs/workbench/contrib/logs/browser/logs.contribution.js';
import '@/vs/workbench/contrib/git/browser/workspaceGit.js';
import '@/vs/workbench/contrib/terminal/browser/workspaceProcesses.js';

// Localization
import '@/vs/workbench/contrib/localization/browser/localization.contribution.js';

// Performance
import '@/vs/workbench/contrib/performance/browser/performance.web.contribution.js';

// Preferences
import '@/vs/workbench/contrib/preferences/browser/keyboardLayoutPicker.js';

// Debug
import '@/vs/workbench/contrib/debug/browser/extensionHostDebugService.js';

// Webview
import '@/vs/workbench/contrib/webview/browser/webview.web.contribution.js';

// Terminal
import '@/vs/workbench/contrib/terminal/browser/terminal.web.contribution.js';
import '@/vs/workbench/contrib/externalTerminal/browser/externalTerminal.contribution.js';
import '@/vs/workbench/contrib/terminal/browser/terminalInstanceService.js';

// Tasks
import '@/vs/workbench/contrib/tasks/browser/taskService.js';

// Tags
import '@/vs/workbench/contrib/tags/browser/workspaceTagsService.js';

// Issues
import '@/vs/workbench/contrib/issue/browser/issue.contribution.js';

// Surveys

// Splash
import '@/vs/workbench/contrib/splash/browser/splash.contribution.js';

// Remote Start Entry for the Web
import '@/vs/workbench/contrib/remote/browser/remoteStartEntry.contribution.js';

// Process Explorer
import '@/vs/workbench/contrib/processExplorer/browser/processExplorer.web.contribution.js';

// Browser View
import '@/vs/workbench/contrib/browserView/browser/browserView.contribution.js';
import '@/vs/workbench/contrib/browserView/browser/simpleBrowser.js';

//#endregion
