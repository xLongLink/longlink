/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

//#region --- editor/workbench core

import '@vswork/editor/editor.all.js';

import '@/vs/workbench/api/browser/extensionHost.contribution.js';
import '@/vs/workbench/browser/workbench.contribution.js';
import '@/vs/workbench/browser/workbench.zenMode.contribution.js';

//#endregion

//#region --- workbench actions

import '@/vs/workbench/browser/actions/textInputActions.js';
import '@/vs/workbench/browser/actions/developerActions.js';
import '@/vs/workbench/browser/actions/helpActions.js';
import '@/vs/workbench/browser/actions/layoutActions.js';
import '@/vs/workbench/browser/actions/listCommands.js';
import '@/vs/workbench/browser/actions/navigationActions.js';
import '@/vs/workbench/browser/actions/windowActions.js';
import '@/vs/workbench/browser/actions/workspaceActions.js';
import '@/vs/workbench/browser/actions/workspaceCommands.js';
import '@/vs/workbench/browser/actions/quickAccessActions.js';
import '@/vs/workbench/browser/actions/widgetNavigationCommands.js';

//#endregion

//#region --- API Extension Points

import '@/vs/workbench/services/actions/common/menusExtensionPoint.js';
import '@/vs/workbench/api/common/configurationExtensionPoint.js';
import '@/vs/workbench/api/browser/viewsExtensionPoint.js';

//#endregion

//#region --- workbench parts

import '@/vs/workbench/browser/parts/editor/editor.contribution.js';
import '@/vs/workbench/browser/parts/editor/diffEditor.workbench.contribution.js';
import '@/vs/workbench/browser/parts/editor/editorParts.js';
import '@/vs/workbench/browser/parts/paneCompositePartService.js';
import '@/vs/workbench/browser/parts/banner/bannerPart.js';
import '@/vs/workbench/browser/parts/statusbar/statusbarPart.js';
import '@/vs/workbench/browser/parts/titlebar/menubar.contribution.js';

//#endregion

//#region --- workbench services

import '@vswork/platform/actions/common/actions.contribution.js';
import '@vswork/platform/undoRedo/common/undoRedoService.js';
import '@/vs/workbench/services/workspaces/common/editSessionIdentityService.js';
import '@/vs/workbench/services/workspaces/common/workspaceFolderLocationService.js';
import '@/vs/workbench/services/extensions/browser/extensionUrlHandler.js';
import '@/vs/workbench/services/keybinding/common/keybindingEditing.js';
import '@/vs/workbench/services/decorations/browser/decorationsService.js';
import '@/vs/workbench/services/dialogs/common/dialogService.js';
import '@/vs/workbench/services/progress/browser/progressService.js';
import '@/vs/workbench/services/editor/browser/codeEditorService.js';
import '@/vs/workbench/services/preferences/browser/preferencesService.js';
import '@/vs/workbench/services/configuration/common/jsonEditingService.js';
import '@/vs/workbench/services/textmodelResolver/common/textModelResolverService.js';
import '@/vs/workbench/services/editor/browser/editorService.js';
import '@/vs/workbench/services/editor/browser/editorResolverService.js';
import '@/vs/workbench/services/history/browser/historyService.js';
import '@/vs/workbench/services/activity/browser/activityService.js';
import '@/vs/workbench/services/keybinding/browser/keybindingService.js';
import '@/vs/workbench/services/untitled/common/untitledTextEditorService.js';
import '@/vs/workbench/services/textresourceProperties/common/textResourcePropertiesService.js';
import '@/vs/workbench/services/textfile/common/textEditorService.js';
import '@/vs/workbench/services/language/common/languageService.js';
import '@/vs/workbench/services/model/common/modelService.js';
import '@/vs/workbench/services/notebook/common/notebookDocumentService.js';
import '@/vs/workbench/services/commands/common/commandService.js';
import '@/vs/workbench/services/themes/browser/workbenchThemeService.js';
import '@/vs/workbench/services/label/common/labelService.js';
import '@/vs/workbench/services/extensions/common/extensionManifestPropertiesService.js';
import '@/vs/workbench/services/extensionManagement/common/extensionGalleryService.js';
import '@/vs/workbench/services/extensionManagement/browser/extensionEnablementService.js';
import '@/vs/workbench/services/extensionManagement/browser/builtinExtensionsScannerService.js';
import '@/vs/workbench/services/extensionRecommendations/common/extensionIgnoredRecommendationsService.js';
import '@/vs/workbench/services/extensionRecommendations/common/workspaceExtensionsConfig.js';
import '@/vs/workbench/services/extensionManagement/common/extensionFeaturesManagemetService.js';
import '@/vs/workbench/services/notification/common/notificationService.js';
import '@/vs/workbench/services/userDataSync/common/userDataSyncUtil.js';
import '@/vs/workbench/services/userDataProfile/browser/userDataProfileImportExportService.js';
import '@/vs/workbench/services/userDataProfile/browser/userDataProfileManagement.js';
import '@/vs/workbench/services/userDataProfile/common/remoteUserDataProfiles.js';
import '@/vs/workbench/services/remote/common/remoteExplorerService.js';
import '@/vs/workbench/services/terminal/common/embedderTerminalService.js';
import '@/vs/workbench/services/workingCopy/common/workingCopyService.js';
import '@/vs/workbench/services/workingCopy/common/workingCopyFileService.js';
import '@/vs/workbench/services/workingCopy/common/workingCopyEditorService.js';
import '@/vs/workbench/services/filesConfiguration/common/filesConfigurationService.js';
import '@/vs/workbench/services/views/browser/viewDescriptorService.js';
import '@/vs/workbench/services/views/browser/viewsService.js';
import '@/vs/workbench/services/quickinput/browser/quickInputService.js';
import '@/vs/workbench/services/userDataSync/browser/userDataSyncWorkbenchService.js';
import '@/vs/workbench/services/authentication/browser/authenticationService.js';
import '@/vs/workbench/services/authentication/browser/authenticationExtensionsService.js';
import '@/vs/workbench/services/authentication/browser/authenticationUsageService.js';
import '@/vs/workbench/services/authentication/browser/authenticationAccessService.js';
import '@/vs/workbench/services/authentication/browser/dynamicAuthenticationProviderStorageService.js';
import '@/vs/workbench/services/authentication/browser/authenticationQueryService.js';
import '@vswork/platform/hover/browser/hoverService.js';
import '@vswork/platform/userInteraction/browser/userInteractionServiceImpl.js';
import '@/vs/workbench/services/outline/browser/outlineService.js';
import '@/vs/workbench/services/languageDetection/browser/languageDetectionWorkerServiceImpl.js';
import '@vswork/editor/common/services/languageFeaturesService.js';
import '@vswork/editor/common/services/semanticTokensStylingService.js';
import '@vswork/editor/common/services/treeViewsDndService.js';
import '@/vs/workbench/services/textMate/browser/textMateTokenizationFeature.contribution.js';
import '@/vs/workbench/services/treeSitter/browser/treeSitter.contribution.js';
import '@/vs/workbench/services/userActivity/common/userActivityService.js';
import '@/vs/workbench/services/userActivity/browser/userActivityBrowser.js';
import '@/vs/workbench/services/userAttention/browser/userAttentionBrowser.js';
import '@/vs/workbench/services/editor/browser/editorPaneService.js';
import '@/vs/workbench/services/editor/common/customEditorLabelService.js';
import '@/vs/workbench/services/dataChannel/browser/dataChannelService.js';
import '@/vs/workbench/services/github/browser/githubService.js';
import {
    AgentNetworkFilterService,
    IAgentNetworkFilterService
} from '@vswork/platform/networkFilter/common/networkFilterService.js';
import '@/vs/workbench/services/log/common/defaultLogLevels.js';
registerSingleton(IAgentNetworkFilterService, AgentNetworkFilterService, InstantiationType.Delayed);

import { OpenerService } from '@vswork/editor/browser/services/openerService.js';
import { IMarkerDecorationsService } from '@vswork/editor/common/services/markerDecorations.js';
import { MarkerDecorationsService } from '@vswork/editor/common/services/markerDecorationsService.js';
import { ITextResourceConfigurationService } from '@vswork/editor/common/services/textResourceConfiguration.js';
import { TextResourceConfigurationService } from '@vswork/editor/common/services/textResourceConfigurationService.js';
import { ContextKeyService } from '@vswork/platform/contextkey/browser/contextKeyService.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IContextViewService } from '@vswork/platform/contextview/browser/contextView.js';
import { ContextViewService } from '@vswork/platform/contextview/browser/contextViewService.js';
import { IDownloadService } from '@vswork/platform/download/common/download.js';
import { DownloadService } from '@vswork/platform/download/common/downloadService.js';
import { AllowedExtensionsService } from '@vswork/platform/extensionManagement/common/allowedExtensionsService.js';
import { GlobalExtensionEnablementService } from '@vswork/platform/extensionManagement/common/extensionEnablementService.js';
import {
    IAllowedExtensionsService,
    IGlobalExtensionEnablementService
} from '@vswork/platform/extensionManagement/common/extensionManagement.js';
import {
    ExtensionStorageService,
    IExtensionStorageService
} from '@vswork/platform/extensionManagement/common/extensionStorage.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IListService, ListService } from '@vswork/platform/list/browser/listService.js';
import { IMarkerService } from '@vswork/platform/markers/common/markers.js';
import { MarkerService } from '@vswork/platform/markers/common/markerService.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import {
    IgnoredExtensionsManagementService,
    IIgnoredExtensionsManagementService
} from '@vswork/platform/userDataSync/common/ignoredExtensions.js';
import { IUserDataSyncLogService } from '@vswork/platform/userDataSync/common/userDataSync.js';
import { UserDataSyncLogService } from '@vswork/platform/userDataSync/common/userDataSyncLog.js';
import { IWebWorkerService } from '@vswork/platform/webWorker/browser/webWorkerService.js';
import { WebWorkerService } from '@vswork/platform/webWorker/browser/webWorkerServiceImpl.js';

registerSingleton(IUserDataSyncLogService, UserDataSyncLogService, InstantiationType.Delayed);
registerSingleton(IAllowedExtensionsService, AllowedExtensionsService, InstantiationType.Delayed);
registerSingleton(IIgnoredExtensionsManagementService, IgnoredExtensionsManagementService, InstantiationType.Delayed);
registerSingleton(IGlobalExtensionEnablementService, GlobalExtensionEnablementService, InstantiationType.Delayed);
registerSingleton(IExtensionStorageService, ExtensionStorageService, InstantiationType.Delayed);
registerSingleton(IContextViewService, ContextViewService, InstantiationType.Delayed);
registerSingleton(IListService, ListService, InstantiationType.Delayed);
registerSingleton(IMarkerDecorationsService, MarkerDecorationsService, InstantiationType.Delayed);
registerSingleton(IMarkerService, MarkerService, InstantiationType.Delayed);
registerSingleton(IContextKeyService, ContextKeyService, InstantiationType.Delayed);
registerSingleton(ITextResourceConfigurationService, TextResourceConfigurationService, InstantiationType.Delayed);
registerSingleton(IDownloadService, DownloadService, InstantiationType.Delayed);
registerSingleton(IOpenerService, OpenerService, InstantiationType.Delayed);
registerSingleton(IWebWorkerService, WebWorkerService, InstantiationType.Delayed);

//#endregion

//#region --- workbench contributions

// Default Account
import '@/vs/workbench/services/accounts/browser/defaultAccount.js';

// Account Policy Gate
import '@/vs/workbench/services/policies/browser/accountPolicyGate.contribution.js';

// Policy Telemetry
import '@/vs/workbench/services/policies/browser/policyTelemetry.contribution.js';

// Telemetry
import '@/vs/workbench/contrib/telemetry/browser/telemetry.contribution.js';

// Preferences
import '@/vs/workbench/contrib/preferences/browser/preferences.contribution.js';
import '@/vs/workbench/contrib/preferences/browser/configurationEditing.js';
import '@/vs/workbench/contrib/preferences/browser/keybindingsEditorContribution.js';
import '@/vs/workbench/contrib/preferences/browser/preferencesSearch.js';

// Performance
import '@/vs/workbench/contrib/performance/browser/performance.contribution.js';

// Notebook
import '@/vs/workbench/contrib/notebook/browser/notebook.contribution.js';

// Speech
import '@/vs/workbench/contrib/speech/browser/speech.contribution.js';

// Services used by the workbench and extension host

import '@/vs/workbench/contrib/imageCarousel/browser/imageCarousel.contribution.js';

// Screenshot Tool
import '@/vs/workbench/contrib/screenshotTool/browser/screenshotTool.contribution.js';

// Interactive
import '@/vs/workbench/contrib/interactive/browser/interactive.contribution.js';

// repl
import '@/vs/workbench/contrib/replNotebook/browser/repl.contribution.js';

// Testing
import '@/vs/workbench/contrib/testing/browser/testing.contribution.js';

// Logs
import '@/vs/workbench/contrib/logs/common/logs.contribution.js';

// Quickaccess
import '@/vs/workbench/contrib/quickaccess/browser/quickAccess.contribution.js';

// Chats
import '@/vs/workbench/contrib/chats/browser/chats.contribution.js';

// Explorer
import '@/vs/workbench/contrib/files/browser/explorerViewlet.js';
import '@/vs/workbench/contrib/files/browser/fileActions.contribution.js';
import '@/vs/workbench/contrib/files/browser/files.contribution.js';

// Bulk Edit
import '@/vs/workbench/contrib/bulkEdit/browser/bulkEditService.js';
import '@/vs/workbench/contrib/bulkEdit/browser/preview/bulkEdit.contribution.js';

// Rename Symbol Tracker for Inline completions.
import '@/vs/workbench/contrib/inlineCompletions/browser/renameSymbolTrackerService.js';

// Search
import '@/vs/workbench/contrib/search/browser/search.contribution.js';
import '@/vs/workbench/contrib/search/browser/searchView.js';

// Search Editor
import '@/vs/workbench/contrib/searchEditor/browser/searchEditor.contribution.js';
import '@/vs/workbench/contrib/searchEditor/browser/searchResultFeatures.js';

// Sash
import '@/vs/workbench/contrib/sash/browser/sash.contribution.js';

// Git
import '@/vs/workbench/contrib/git/browser/git.contributions.js';
import '@/vs/workbench/contrib/git/browser/remoteSource.js';
import '@/vs/workbench/contrib/github/browser/githubLinkPresentation.contribution.js';

// SCM
import '@/vs/workbench/contrib/scm/browser/scm.contribution.js';
import '@/vs/workbench/contrib/scm/browser/quickDiff.contribution.js';
import '@/vs/workbench/contrib/scm/browser/scm.service.contribution.js';

// Markers
import '@/vs/workbench/contrib/markers/browser/markers.contribution.js';

// Process Explorer
import '@/vs/workbench/contrib/processExplorer/browser/processExplorer.contribution.js';

// Merge Editor
import '@/vs/workbench/contrib/mergeEditor/browser/mergeEditor.contribution.js';
import '@/vs/workbench/contrib/mergeEditor/browser/mergeMarkers/conflictActions.js';

// Multi Diff Editor
import '@/vs/workbench/contrib/multiDiffEditor/browser/multiDiffEditor.contribution.js';

// Named Layouts
import '@/vs/workbench/contrib/namedLayouts/browser/namedLayouts.contribution.js';

// Commands
import '@/vs/workbench/contrib/commands/common/commands.contribution.js';

// Comments
import '@/vs/workbench/contrib/comments/browser/comments.contribution.js';

// URL Support
import '@/vs/workbench/contrib/url/browser/url.contribution.js';

// Webview
import '@/vs/workbench/contrib/webview/browser/webview.contribution.js';
import '@/vs/workbench/contrib/webviewPanel/browser/webviewPanel.contribution.js';
import '@/vs/workbench/contrib/webviewView/browser/webviewView.contribution.js';
import '@/vs/workbench/contrib/customEditor/browser/customEditor.contribution.js';
import '@/vs/workbench/contrib/artcraft/browser/artcraft.contribution.js';

// Media Preview
import '@/vs/workbench/contrib/mediaPreview/browser/mediaPreview.contribution.js';

// External Uri Opener
import '@/vs/workbench/contrib/externalUriOpener/common/externalUriOpener.contribution.js';

// Extensions Management
import '@/vs/workbench/contrib/extensions/browser/extensions.contribution.js';

// Output View
import '@/vs/workbench/contrib/output/browser/output.contribution.js';
import '@/vs/workbench/contrib/output/browser/outputView.js';

// Terminal
import '@/vs/workbench/contrib/terminal/terminal.all.js';

// External terminal
import '@/vs/workbench/contrib/externalTerminal/browser/externalTerminal.contribution.js';

// Relauncher
import '@/vs/workbench/contrib/relauncher/browser/relauncher.contribution.js';

// Modern UI (experimental)
import '@/vs/workbench/contrib/modernUI/browser/modernUI.contribution.js';

// Tasks
import '@/vs/workbench/contrib/tasks/browser/task.contribution.js';

// Remote
import '@/vs/workbench/contrib/remote/common/remote.contribution.js';
import '@/vs/workbench/contrib/remote/browser/remote.contribution.js';

// Emmet
import '@/vs/workbench/contrib/emmet/browser/emmet.contribution.js';
import '@/vs/workbench/contrib/webLanguages/browser/webLanguages.contribution.js';

// CodeEditor Contributions
import '@/vs/workbench/contrib/codeEditor/browser/codeEditor.contribution.js';

// Markdown
import '@/vs/workbench/contrib/markdown/browser/markdown.contribution.js';

// Keybindings Contributions
import '@/vs/workbench/contrib/keybindings/browser/keybindings.contribution.js';

// Formatter Help
import '@/vs/workbench/contrib/format/browser/format.contribution.js';

// Folding
import '@/vs/workbench/contrib/folding/browser/folding.contribution.js';

// Limit Indicator
import '@/vs/workbench/contrib/limitIndicator/browser/limitIndicator.contribution.js';

// Inlay Hint Accessibility
import '@/vs/workbench/contrib/inlayHints/browser/inlayHintsAccessibilty.js';

// Themes
import '@/vs/workbench/contrib/themes/browser/themes.contribution.js';

// Update
import '@/vs/workbench/contrib/update/browser/update.contribution.js';

// Surveys
import '@/vs/workbench/contrib/surveys/browser/nps.contribution.js';
import '@/vs/workbench/contrib/surveys/browser/languageSurveys.contribution.js';

// Startup and empty views
import '@/vs/workbench/contrib/files/browser/startupEditor.js';
import '@/vs/workbench/contrib/welcomeViews/common/viewsWelcome.contribution.js';
import '@/vs/workbench/contrib/welcomeViews/common/newFile.contribution.js';

// Call Hierarchy
import '@/vs/workbench/contrib/callHierarchy/browser/callHierarchy.contribution.js';

// Type Hierarchy
import '@/vs/workbench/contrib/typeHierarchy/browser/typeHierarchy.contribution.js';
import '@/vs/workbench/contrib/references/browser/references.contribution.js';

// Outline
import '@/vs/workbench/contrib/codeEditor/browser/outline/documentSymbolsOutline.js';
import '@/vs/workbench/contrib/outline/browser/outline.contribution.js';

// Language Detection
import '@/vs/workbench/contrib/languageDetection/browser/languageDetection.contribution.js';

// Language Status
import '@/vs/workbench/contrib/languageStatus/browser/languageStatus.contribution.js';

// Authentication
import '@/vs/workbench/contrib/authentication/browser/authentication.contribution.js';

// User Data Sync
import '@/vs/workbench/contrib/userDataSync/browser/userDataSync.contribution.js';

// Continue Edit Session
import '@/vs/workbench/contrib/editSessions/browser/editSessions.contribution.js';

// Code Actions
import '@/vs/workbench/contrib/codeActions/browser/codeActions.contribution.js';

// Timeline
import '@/vs/workbench/contrib/timeline/browser/timeline.service.contribution.js';

// Local History
import '@/vs/workbench/contrib/localHistory/browser/localHistory.contribution.js';

// Workspaces
import '@/vs/workbench/contrib/workspaces/browser/workspaces.contribution.js';
import '@/vs/workbench/contrib/workspaces/browser/folderLocationWorkingSets.contribution.js';

// List
import '@/vs/workbench/contrib/list/browser/list.contribution.js';

// Accessibility Signals
import '@/vs/workbench/contrib/accessibilitySignals/browser/accessibilitySignal.contribution.js';

// Accessibility
import '@/vs/workbench/contrib/accessibility/browser/accessibility.contribution.js';

// Metered Connection
import '@/vs/workbench/contrib/meteredConnection/browser/meteredConnection.contribution.js';

// Share
import '@/vs/workbench/contrib/share/browser/share.contribution.js';

// Synchronized Scrolling
import '@/vs/workbench/contrib/scrollLocking/browser/scrollLocking.contribution.js';

// Inline Completions
import '@/vs/workbench/contrib/inlineCompletions/browser/inlineCompletions.contribution.js';

// Drop or paste into
import '@/vs/workbench/contrib/dropOrPasteInto/browser/dropOrPasteInto.contribution.js';

// Edit Telemetry

// Opener
import '@/vs/workbench/contrib/opener/browser/opener.contribution.js';

//#endregion
