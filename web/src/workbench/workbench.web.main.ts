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

import '@/workbench/workbench.common.main.js';

//#endregion

//#region --- workbench parts

import '@/workbench/browser/parts/dialogs/dialog.web.contribution.js';

//#endregion

//#region --- workbench (web main)

import '@/workbench/browser/web.main.js';

//#endregion

//#region --- workbench services

import '@/workbench/services/integrity/browser/integrityService.js';
import '@/workbench/services/search/browser/searchService.js';
import '@/workbench/services/textfile/browser/browserTextFileService.js';
import '@/workbench/services/keybinding/browser/keyboardLayoutService.js';
import '@/workbench/services/extensions/browser/extensionService.js';
import '@/workbench/services/extensions/browser/extensionLockService.js';
import '@/workbench/services/extensionManagement/browser/extensionsProfileScannerService.js';
import '@/workbench/services/extensions/browser/extensionsScannerService.js';
import '@/workbench/services/extensionManagement/common/extensionManagementServerService.js';
import '@/workbench/services/url/browser/urlService.js';
import '@/workbench/services/workspaces/browser/workspacesService.js';
import '@/workbench/services/workspaces/browser/workspaceEditingService.js';
import '@/workbench/services/dialogs/browser/fileDialogService.js';
import '@/workbench/services/host/browser/browserHostService.js';
import '@/platform/meteredConnection/browser/meteredConnectionService.js';
import '@/workbench/services/lifecycle/browser/lifecycleService.js';
import '@/workbench/services/clipboard/browser/clipboardService.js';
import '@/workbench/services/localization/browser/localeService.js';
import '@/workbench/services/path/browser/pathService.js';
import '@/workbench/services/themes/browser/browserHostColorSchemeService.js';
import '@/workbench/services/encryption/browser/encryptionService.js';
import '@/workbench/services/imageResize/browser/imageResizeService.js';
import '@/workbench/services/secrets/browser/secretStorageService.js';
import '@/workbench/services/workingCopy/browser/workingCopyBackupService.js';
import '@/workbench/services/files/browser/elevatedFileService.js';
import '@/workbench/services/workingCopy/browser/workingCopyHistoryService.js';
import '@/workbench/services/userDataProfile/browser/userDataProfileStorageService.js';
import '@/workbench/services/configurationResolver/browser/configurationResolverService.js';
import '@/platform/extensionResourceLoader/browser/extensionResourceLoaderService.js';
import '@/workbench/services/auxiliaryWindow/browser/auxiliaryWindowService.js';
import '@/workbench/services/power/browser/powerService.js';

import { AccessibilityService } from '@/platform/accessibility/browser/accessibilityService.js';
import { IAccessibilityService } from '@/platform/accessibility/common/accessibility.js';
import { ContextMenuService } from '@/platform/contextview/browser/contextMenuService.js';
import { IContextMenuService } from '@/platform/contextview/browser/contextView.js';
import { IDiagnosticsService, NullDiagnosticsService } from '@/platform/diagnostics/common/diagnostics.js';
import { InstantiationType, registerSingleton } from '@/platform/instantiation/common/extensions.js';
import { WebLanguagePacksService } from '@/platform/languagePacks/browser/languagePacks.js';
import { ILanguagePackService } from '@/platform/languagePacks/common/languagePacks.js';
import { ICustomEndpointTelemetryService, ITelemetryService } from '@/platform/telemetry/common/telemetry.js';
import {
    NullEndpointTelemetryService,
    NullTelemetryServiceShape
} from '@/platform/telemetry/common/telemetryUtils.js';
import {
    ISharedWebContentExtractorService,
    IWebContentExtractorService,
    NullSharedWebContentExtractorService,
    NullWebContentExtractorService
} from '@/platform/webContentExtractor/common/webContentExtractor.js';

import { BrowserTitleService } from '@/workbench/services/title/browser/browserTitleService.js';
import { IProfileAwareExtensionManagementService } from '@/workbench/services/extensionManagement/common/extensionManagement.js';
import { WebExtensionManagementService } from '@/workbench/services/extensionManagement/common/webExtensionManagementService.js';
import { ITimerService, TimerService } from '@/workbench/services/timer/browser/timerService.js';
import { ITitleService } from '@/workbench/services/title/browser/titleService.js';

registerSingleton(IProfileAwareExtensionManagementService, WebExtensionManagementService, InstantiationType.Delayed);
registerSingleton(IAccessibilityService, AccessibilityService, InstantiationType.Delayed);
registerSingleton(IContextMenuService, ContextMenuService, InstantiationType.Delayed);
registerSingleton(ITitleService, BrowserTitleService, InstantiationType.Eager);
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
import '@/workbench/contrib/logs/browser/logs.contribution.js';
import '@/workbench/contrib/git/browser/workspaceGit.js';
import '@/workbench/contrib/terminal/browser/workspaceProcesses.js';

// Localization
import '@/workbench/contrib/localization/browser/localization.contribution.js';

// Performance
import '@/workbench/contrib/performance/browser/performance.web.contribution.js';

// Preferences
import '@/workbench/contrib/preferences/browser/keyboardLayoutPicker.js';

// Webview
import '@/workbench/contrib/webview/browser/webview.web.contribution.js';

// Terminal
import '@/workbench/contrib/terminal/browser/terminal.web.contribution.js';
import '@/workbench/contrib/externalTerminal/browser/externalTerminal.contribution.js';
import '@/workbench/contrib/terminal/browser/terminalInstanceService.js';

// Tags
import '@/workbench/contrib/tags/browser/workspaceTagsService.js';

// Issues
import '@/workbench/contrib/issue/browser/issue.contribution.js';

// Splash
import '@/workbench/contrib/splash/browser/splash.contribution.js';

// Browser View
import '@/workbench/contrib/browserView/browser/browserView.contribution.js';
import '@/workbench/contrib/browserView/browser/simpleBrowser.contribution.js';

//#endregion
