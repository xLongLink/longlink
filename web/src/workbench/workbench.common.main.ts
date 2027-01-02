/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

//#region --- editor/workbench core

import '@/editor/editor.all.js';

import '@/workbench/api/browser/extensionPoints.contribution.js';
import '@/workbench/browser/workbench.contribution.js';
import '@/workbench/browser/workbench.zenMode.contribution.js';

//#endregion

//#region --- workbench actions

import '@/workbench/browser/actions/textInputActions.js';
import '@/workbench/browser/actions/developerActions.js';
import '@/workbench/browser/actions/helpActions.js';
import '@/workbench/browser/actions/layoutActions.js';
import '@/workbench/browser/actions/listCommands.js';
import '@/workbench/browser/actions/navigationActions.js';
import '@/workbench/browser/actions/windowActions.js';
import '@/workbench/browser/actions/workspaceActions.js';
import '@/workbench/browser/actions/workspaceCommands.js';
import '@/workbench/browser/actions/quickAccessActions.js';
import '@/workbench/browser/actions/widgetNavigationCommands.js';
import '@/workbench/browser/parts/activitybar/activitybarActions.js';
import '@/workbench/browser/parts/editor/breadcrumbsActions.js';
import '@/workbench/browser/parts/views/viewPaneContainerActions.js';
import '@/workbench/contrib/files/browser/explorerViewActions.js';
import '@/workbench/contrib/files/browser/openEditorsViewActions.js';
import '@/workbench/contrib/notebook/browser/notebookKernelAction.js';
import '@/workbench/contrib/notebook/browser/notebookViewZoneAction.js';
import '@/workbench/services/userDataProfile/browser/iconSelectBoxCommands.js';

//#endregion

//#region --- API Extension Points

import '@/workbench/services/actions/common/menusExtensionPoint.js';
import '@/workbench/api/common/configurationExtensionPoint.js';
import '@/workbench/api/browser/viewsExtensionPoint.js';

//#endregion

//#region --- workbench parts

import '@/workbench/browser/parts/editor/editor.contribution.js';
import '@/workbench/browser/parts/editor/diffEditor.workbench.contribution.js';
import '@/workbench/browser/parts/editor/editorParts.js';
import '@/workbench/browser/parts/paneCompositePartService.js';
import '@/workbench/browser/parts/banner/banner.contribution.js';
import '@/workbench/services/statusbar/browser/statusbarService.js';
import '@/workbench/browser/parts/titlebar/menubar.contribution.js';

//#endregion

//#region --- workbench services

import '@/platform/actions/common/actions.contribution.js';
import '@/platform/undoRedo/common/undoRedoService.js';
import '@/workbench/services/workspaces/common/editSessionIdentityService.js';
import '@/workbench/services/workspaces/common/workspaceFolderLocationService.js';
import '@/workbench/services/extensions/browser/extensionUrlHandler.js';
import '@/workbench/services/keybinding/common/keybindingEditing.js';
import '@/workbench/services/decorations/browser/decorationsService.js';
import '@/workbench/services/dialogs/common/dialogService.js';
import '@/workbench/services/progress/browser/progressService.js';
import '@/workbench/services/editor/browser/codeEditorService.js';
import '@/workbench/services/preferences/browser/preferencesService.js';
import '@/workbench/services/configuration/common/jsonEditingService.js';
import '@/workbench/services/textmodelResolver/common/textModelResolverService.js';
import '@/workbench/services/editor/browser/editorService.js';
import '@/workbench/services/editor/browser/editorResolverService.js';
import '@/workbench/services/history/browser/historyService.js';
import '@/workbench/services/activity/browser/activityService.js';
import '@/workbench/services/keybinding/browser/keybindingService.js';
import '@/workbench/services/untitled/common/untitledTextEditorService.js';
import '@/workbench/services/textresourceProperties/common/textResourcePropertiesService.js';
import '@/workbench/services/textfile/common/textEditorService.js';
import '@/workbench/services/language/common/languageService.js';
import '@/workbench/services/model/common/modelService.js';
import '@/workbench/services/notebook/common/notebookDocumentService.js';
import '@/workbench/services/commands/common/commandService.js';
import '@/workbench/services/themes/browser/workbenchThemeService.js';
import '@/workbench/services/label/common/labelService.js';
import '@/workbench/services/extensions/common/extensionManifestPropertiesService.js';
import '@/workbench/services/extensionManagement/browser/extensionEnablementService.js';
import '@/workbench/services/extensionManagement/browser/builtinExtensionsScannerService.js';
import '@/workbench/services/extensionManagement/common/extensionFeaturesManagemetService.js';
import '@/workbench/services/notification/common/notificationService.js';
import '@/workbench/services/userDataProfile/browser/userDataProfileImportExportService.js';
import '@/workbench/services/userDataProfile/browser/userDataProfileManagement.js';
import '@/workbench/services/terminal/common/embedderTerminalService.js';
import '@/workbench/services/workingCopy/common/workingCopyService.js';
import '@/workbench/services/workingCopy/common/workingCopyFileService.js';
import '@/workbench/services/workingCopy/common/workingCopyEditorService.js';
import '@/workbench/services/filesConfiguration/common/filesConfigurationService.js';
import '@/workbench/services/views/browser/viewDescriptorService.js';
import '@/workbench/services/views/browser/viewsService.js';
import '@/workbench/services/quickinput/browser/quickInputService.js';
import '@/platform/hover/browser/hoverService.js';
import '@/platform/userInteraction/browser/userInteractionServiceImpl.js';
import '@/workbench/services/outline/browser/outlineService.js';
import '@/workbench/services/languageDetection/browser/languageDetectionWorkerServiceImpl.js';
import '@/editor/common/services/languageFeaturesService.js';
import '@/editor/common/services/semanticTokensStylingService.js';
import '@/editor/common/services/treeViewsDndService.js';
import '@/workbench/services/textMate/browser/textMateTokenizationFeature.contribution.js';
import '@/workbench/services/treeSitter/browser/treeSitter.contribution.js';
import '@/workbench/services/userActivity/common/userActivityService.js';
import '@/workbench/services/userActivity/browser/userActivityBrowser.js';
import '@/workbench/services/userAttention/browser/userAttentionBrowser.js';
import '@/workbench/services/editor/browser/editorPaneService.js';
import '@/workbench/services/editor/common/customEditorLabelService.js';
import '@/workbench/services/dataChannel/browser/dataChannelService.js';
import {
    AgentNetworkFilterService,
    IAgentNetworkFilterService
} from '@/platform/networkFilter/common/networkFilterService.js';
import '@/workbench/services/log/common/defaultLogLevels.js';
registerSingleton(IAgentNetworkFilterService, AgentNetworkFilterService, InstantiationType.Delayed);

import { OpenerService } from '@/editor/browser/services/openerService.js';
import { IMarkerDecorationsService } from '@/editor/common/services/markerDecorations.js';
import { MarkerDecorationsService } from '@/editor/common/services/markerDecorationsService.js';
import { ITextResourceConfigurationService } from '@/editor/common/services/textResourceConfiguration.js';
import { TextResourceConfigurationService } from '@/editor/common/services/textResourceConfigurationService.js';
import { ContextKeyService } from '@/platform/contextkey/browser/contextKeyService.js';
import { IContextKeyService } from '@/platform/contextkey/common/contextkey.js';
import { IContextViewService } from '@/platform/contextview/browser/contextView.js';
import { ContextViewService } from '@/platform/contextview/browser/contextViewService.js';
import { IDownloadService } from '@/platform/download/common/download.js';
import { DownloadService } from '@/platform/download/common/downloadService.js';
import { AllowedExtensionsService } from '@/platform/extensionManagement/common/allowedExtensionsService.js';
import { GlobalExtensionEnablementService } from '@/platform/extensionManagement/common/extensionEnablementService.js';
import {
    IAllowedExtensionsService,
    IGlobalExtensionEnablementService
} from '@/platform/extensionManagement/common/extensionManagement.js';
import {
    ExtensionStorageService,
    IExtensionStorageService
} from '@/platform/extensionManagement/common/extensionStorage.js';
import { InstantiationType, registerSingleton } from '@/platform/instantiation/common/extensions.js';
import { IListService, ListService } from '@/platform/list/browser/listService.js';
import { IMarkerService } from '@/platform/markers/common/markers.js';
import { MarkerService } from '@/platform/markers/common/markerService.js';
import { IOpenerService } from '@/platform/opener/common/opener.js';
import { IWebWorkerService } from '@/platform/webWorker/browser/webWorkerService.js';
import { WebWorkerService } from '@/platform/webWorker/browser/webWorkerServiceImpl.js';

registerSingleton(IAllowedExtensionsService, AllowedExtensionsService, InstantiationType.Delayed);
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
import '@/workbench/services/accounts/browser/defaultAccount.js';

// Account Policy Gate
import '@/workbench/services/policies/browser/accountPolicyGate.contribution.js';

// Policy Telemetry
import '@/workbench/services/policies/browser/policyTelemetry.contribution.js';

// Telemetry
import '@/workbench/contrib/telemetry/browser/telemetry.contribution.js';

// Preferences
import '@/workbench/contrib/preferences/browser/preferences.contribution.js';
import '@/workbench/contrib/preferences/browser/configurationEditing.js';
import '@/workbench/contrib/preferences/browser/keybindingsEditorContribution.js';
import '@/workbench/contrib/preferences/browser/preferencesSearch.js';

// Performance
import '@/workbench/contrib/performance/browser/performance.contribution.js';

// Notebook
import '@/workbench/contrib/notebook/browser/notebook.contribution.js';

// Services used by the workbench and extension host

import '@/workbench/contrib/imageCarousel/browser/imageCarousel.contribution.js';

// Interactive
import '@/workbench/contrib/interactive/browser/interactive.contribution.js';

// repl
import '@/workbench/contrib/replNotebook/browser/repl.contribution.js';

// Logs
import '@/workbench/contrib/logs/common/logs.contribution.js';

// Quickaccess
import '@/workbench/contrib/quickaccess/browser/quickAccess.contribution.js';

// Chats
import '@/workbench/contrib/chats/browser/chats.contribution.js';

// Explorer
import '@/workbench/contrib/files/browser/explorerViewlet.contribution.js';
import '@/workbench/contrib/files/browser/fileActions.contribution.js';
import '@/workbench/contrib/files/browser/files.contribution.js';

// Bulk Edit
import '@/workbench/contrib/bulkEdit/browser/bulkEditService.js';
import '@/workbench/contrib/bulkEdit/browser/preview/bulkEdit.contribution.js';

// Rename Symbol Tracker for Inline completions.
import '@/workbench/contrib/inlineCompletions/browser/renameSymbolTrackerService.js';

// Search
import '@/workbench/contrib/search/browser/search.contribution.js';
import '@/ui/features/search/searchView.js';

// Search Editor
import '@/workbench/contrib/searchEditor/browser/searchEditor.contribution.js';
import '@/workbench/contrib/searchEditor/browser/searchResultFeatures.js';

// Sash
import '@/workbench/contrib/sash/browser/sash.contribution.js';

// Git
import '@/workbench/contrib/git/browser/git.contributions.js';
import '@/workbench/contrib/git/browser/remoteSource.js';

// SCM
import '@/workbench/contrib/scm/browser/scm.contribution.js';
import '@/workbench/contrib/scm/browser/quickDiff.contribution.js';
import '@/workbench/contrib/scm/browser/scm.service.contribution.js';

// Markers
import '@/workbench/contrib/markers/browser/markers.contribution.js';

// Merge Editor
import '@/workbench/contrib/mergeEditor/browser/mergeEditor.contribution.js';
import '@/workbench/contrib/mergeEditor/browser/mergeMarkers/conflictActions.js';

// Multi Diff Editor
import '@/workbench/contrib/multiDiffEditor/browser/multiDiffEditor.contribution.js';

// Named Layouts
import '@/workbench/contrib/namedLayouts/browser/namedLayouts.contribution.js';

// Commands
import '@/workbench/contrib/commands/common/commands.contribution.js';

// URL Support
import '@/workbench/contrib/url/browser/url.contribution.js';

// Webview
import '@/workbench/contrib/webview/browser/webview.contribution.js';
import '@/workbench/contrib/webviewPanel/browser/webviewPanel.contribution.js';
import '@/workbench/contrib/webviewView/browser/webviewView.contribution.js';
import '@/workbench/contrib/customEditor/browser/customEditor.contribution.js';

// Media Preview
import '@/workbench/contrib/mediaPreview/browser/mediaPreview.contribution.js';

// External Uri Opener
import '@/workbench/contrib/externalUriOpener/common/externalUriOpener.contribution.js';

// Extensions Management
import '@/workbench/contrib/extensions/browser/extensions.contribution.js';

// Output View
import '@/workbench/contrib/output/browser/output.contribution.js';
import '@/ui/features/output/outputView.js';

// Terminal
import '@/workbench/contrib/terminal/terminal.all.js';

// External terminal
import '@/workbench/contrib/externalTerminal/browser/externalTerminal.contribution.js';

// Relauncher
import '@/workbench/contrib/relauncher/browser/relauncher.contribution.js';

// Modern UI (experimental)
import '@/workbench/contrib/modernUI/browser/modernUI.contribution.js';

// Emmet
import '@/workbench/contrib/emmet/browser/emmet.contribution.js';
import '@/workbench/contrib/webLanguages/browser/webLanguages.contribution.js';

// CodeEditor Contributions
import '@/workbench/contrib/codeEditor/browser/codeEditor.contribution.js';

// Markdown
import '@/workbench/contrib/markdown/browser/markdown.contribution.js';

// Keybindings Contributions
import '@/workbench/contrib/keybindings/browser/keybindings.contribution.js';

// Formatter Help
import '@/workbench/contrib/format/browser/format.contribution.js';

// Folding
import '@/workbench/contrib/folding/browser/folding.contribution.js';

// Limit Indicator
import '@/workbench/contrib/limitIndicator/browser/limitIndicator.contribution.js';

// Inlay Hint Accessibility
import '@/workbench/contrib/inlayHints/browser/inlayHintsAccessibilty.js';

// Themes
import '@/workbench/contrib/themes/browser/themes.contribution.js';

// Startup and empty views
import '@/workbench/contrib/files/browser/startupEditor.js';
import '@/workbench/contrib/welcomeViews/common/viewsWelcome.contribution.js';
import '@/workbench/contrib/welcomeViews/common/newFile.contribution.js';

// Call Hierarchy
import '@/workbench/contrib/callHierarchy/browser/callHierarchy.contribution.js';

// Type Hierarchy
import '@/workbench/contrib/typeHierarchy/browser/typeHierarchy.contribution.js';
import '@/workbench/contrib/references/browser/references.contribution.js';

// Outline
import '@/workbench/contrib/codeEditor/browser/outline/documentSymbolsOutline.js';
import '@/workbench/contrib/outline/browser/outline.contribution.js';

// Language Detection
import '@/workbench/contrib/languageDetection/browser/languageDetection.contribution.js';

// Language Status
import '@/workbench/contrib/languageStatus/browser/languageStatus.contribution.js';

// Code Actions
import '@/workbench/contrib/codeActions/browser/codeActions.contribution.js';

// Timeline
import '@/workbench/contrib/timeline/browser/timeline.service.contribution.js';

// Local History
import '@/workbench/contrib/localHistory/browser/localHistory.contribution.js';

// Workspaces
import '@/workbench/contrib/workspaces/browser/workspaces.contribution.js';
import '@/workbench/contrib/workspaces/browser/folderLocationWorkingSets.contribution.js';

// List
import '@/workbench/contrib/list/browser/list.contribution.js';

// Accessibility Signals
import '@/workbench/contrib/accessibilitySignals/browser/accessibilitySignal.contribution.js';

// Accessibility
import '@/workbench/contrib/accessibility/browser/accessibility.contribution.js';

// Metered Connection
import '@/workbench/contrib/meteredConnection/browser/meteredConnection.contribution.js';

// Synchronized Scrolling
import '@/workbench/contrib/scrollLocking/browser/scrollLocking.contribution.js';

// Inline Completions
import '@/workbench/contrib/inlineCompletions/browser/inlineCompletions.contribution.js';

// Drop or paste into
import '@/workbench/contrib/dropOrPasteInto/browser/dropOrPasteInto.contribution.js';

// Edit Telemetry

// Opener
import '@/workbench/contrib/opener/browser/opener.contribution.js';

//#endregion
