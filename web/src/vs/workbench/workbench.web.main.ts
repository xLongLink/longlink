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

import './workbench.common.main.js';

//#endregion

//#region --- workbench parts

import './browser/parts/dialogs/dialog.web.contribution.js';

//#endregion

//#region --- workbench (web main)

import './browser/web.main.js';

//#endregion

//#region --- workbench services

import './services/integrity/browser/integrityService.js';
import './services/search/browser/searchService.js';
import './services/textfile/browser/browserTextFileService.js';
import './services/keybinding/browser/keyboardLayoutService.js';
import './services/extensions/browser/extensionService.js';
import './services/extensions/browser/extensionLockService.js';
import './services/extensionManagement/browser/extensionsProfileScannerService.js';
import './services/extensions/browser/extensionsScannerService.js';
import './services/extensionManagement/common/extensionManagementServerService.js';
import './services/url/browser/urlService.js';
import './services/update/browser/updateService.js';
import './services/workspaces/browser/workspacesService.js';
import './services/workspaces/browser/workspaceEditingService.js';
import './services/dialogs/browser/fileDialogService.js';
import './services/host/browser/browserHostService.js';
import '@vswork/platform/meteredConnection/browser/meteredConnectionService.js';
import './services/lifecycle/browser/lifecycleService.js';
import './services/clipboard/browser/clipboardService.js';
import './services/localization/browser/localeService.js';
import './services/path/browser/pathService.js';
import './services/themes/browser/browserHostColorSchemeService.js';
import './services/encryption/browser/encryptionService.js';
import './services/imageResize/browser/imageResizeService.js';
import './services/secrets/browser/secretStorageService.js';
import './services/workingCopy/browser/workingCopyBackupService.js';
import './services/tunnel/browser/tunnelService.js';
import './services/files/browser/elevatedFileService.js';
import './services/workingCopy/browser/workingCopyHistoryService.js';
import './services/userDataSync/browser/webUserDataSyncEnablementService.js';
import './services/userDataProfile/browser/userDataProfileStorageService.js';
import './services/configurationResolver/browser/configurationResolverService.js';
import '@vswork/platform/extensionResourceLoader/browser/extensionResourceLoaderService.js';
import './services/auxiliaryWindow/browser/auxiliaryWindowService.js';
import './services/power/browser/powerService.js';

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

import { BrowserTitleService } from './browser/parts/titlebar/titlebarPart.js';
import { IWorkbenchExtensionManagementService } from './services/extensionManagement/common/extensionManagement.js';
import { ExtensionManagementService } from './services/extensionManagement/common/extensionManagementService.js';
import { ITimerService, TimerService } from './services/timer/browser/timerService.js';
import { ITitleService } from './services/title/browser/titleService.js';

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
import './contrib/logs/browser/logs.contribution.js';
import './contrib/git/browser/workspaceGit.js';
import './contrib/terminal/browser/workspaceProcesses.js';

// Localization
import './contrib/localization/browser/localization.contribution.js';

// Performance
import './contrib/performance/browser/performance.web.contribution.js';

// Preferences
import './contrib/preferences/browser/keyboardLayoutPicker.js';

// Debug
import './contrib/debug/browser/extensionHostDebugService.js';

// Webview
import './contrib/webview/browser/webview.web.contribution.js';

// Terminal
import './contrib/terminal/browser/terminal.web.contribution.js';
import './contrib/externalTerminal/browser/externalTerminal.contribution.js';
import './contrib/terminal/browser/terminalInstanceService.js';

// Tasks
import './contrib/tasks/browser/taskService.js';

// Tags
import './contrib/tags/browser/workspaceTagsService.js';

// Issues
import './contrib/issue/browser/issue.contribution.js';

// Surveys

// Splash
import './contrib/splash/browser/splash.contribution.js';

// Remote Start Entry for the Web
import './contrib/remote/browser/remoteStartEntry.contribution.js';

// Process Explorer
import './contrib/processExplorer/browser/processExplorer.web.contribution.js';

// Browser View
import './contrib/browserView/browser/browserView.contribution.js';
import './contrib/browserView/browser/simpleBrowser.js';

//#endregion
