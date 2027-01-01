/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';

import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { TokenClassificationExtensionPoints } from '@/vs/workbench/services/themes/common/tokenClassificationExtensionPoint.js';
// --- other interested parties
import { JSONValidationExtensionPoint } from '@/vs/workbench/api/common/jsonValidationExtensionPoint.js';
import { StatusBarItemsExtensionPoint } from '@/vs/workbench/api/browser/statusBarExtensionPoint.js';

// --- mainThread participants
import '@/vs/workbench/api/browser/mainThreadLocalization.js';
import '@/vs/workbench/api/browser/mainThreadBulkEdits.js';
import '@/vs/workbench/api/browser/mainThreadCodeInsets.js';
import '@/vs/workbench/api/browser/mainThreadCLICommands.js';
import '@/vs/workbench/api/browser/mainThreadClipboard.js';
import '@/vs/workbench/api/browser/mainThreadCommands.js';
import '@/vs/workbench/api/browser/mainThreadConfiguration.js';
import '@/vs/workbench/api/browser/mainThreadConsole.js';
import '@/vs/workbench/api/browser/mainThreadDecorations.js';
import '@/vs/workbench/api/browser/mainThreadDiagnostics.js';
import '@/vs/workbench/api/browser/mainThreadDialogs.js';
import '@/vs/workbench/api/browser/mainThreadDocumentContentProviders.js';
import '@/vs/workbench/api/browser/mainThreadDocuments.js';
import '@/vs/workbench/api/browser/mainThreadDocumentsAndEditors.js';
import '@/vs/workbench/api/browser/mainThreadEditor.js';
import '@/vs/workbench/api/browser/mainThreadEditors.js';
import '@/vs/workbench/api/browser/mainThreadEditorTabs.js';
import '@/vs/workbench/api/browser/mainThreadErrors.js';
import '@/vs/workbench/api/browser/mainThreadExtensionService.js';
import '@/vs/workbench/api/browser/mainThreadFileSystem.js';
import '@/vs/workbench/api/browser/mainThreadFileSystemEventService.js';
import '@/vs/workbench/api/browser/mainThreadLanguageFeatures.js';
import '@/vs/workbench/api/browser/mainThreadLanguages.js';
import '@/vs/workbench/api/browser/mainThreadLogService.js';
import '@/vs/workbench/api/browser/mainThreadMessageService.js';
import '@/vs/workbench/api/browser/mainThreadManagedSockets.js';
import '@/vs/workbench/api/browser/mainThreadBrowserTunnelProxy.js';
import '@/vs/workbench/api/browser/mainThreadOutputService.js';
import '@/vs/workbench/api/browser/mainThreadProgress.js';
import '@/vs/workbench/api/browser/mainThreadQuickDiff.js';
import '@/vs/workbench/api/browser/mainThreadDocumentDiff.js';
import '@/vs/workbench/api/browser/mainThreadQuickOpen.js';
import '@/vs/workbench/api/browser/mainThreadRemoteConnectionData.js';
import '@/vs/workbench/api/browser/mainThreadSaveParticipant.js';
import '@/vs/workbench/api/browser/mainThreadSpeech.js';
import '@/vs/workbench/api/browser/mainThreadEditSessionIdentityParticipant.js';
import '@/vs/workbench/api/browser/mainThreadSCM.js';
import '@/vs/workbench/api/browser/mainThreadSearch.js';
import '@/vs/workbench/api/browser/mainThreadStatusBar.js';
import '@/vs/workbench/api/browser/mainThreadStorage.js';
import '@/vs/workbench/api/browser/mainThreadTelemetry.js';
import '@/vs/workbench/api/browser/mainThreadTerminalService.js';
import '@/vs/workbench/api/browser/mainThreadTerminalShellIntegration.js';
import '@/vs/workbench/api/browser/mainThreadTheming.js';
import '@/vs/workbench/api/browser/mainThreadTreeViews.js';
import '@/vs/workbench/api/browser/mainThreadDownloadService.js';
import '@/vs/workbench/api/browser/mainThreadUrls.js';
import '@/vs/workbench/api/browser/mainThreadUriOpeners.js';
import '@/vs/workbench/api/browser/mainThreadWindow.js';
import '@/vs/workbench/api/browser/mainThreadPower.js';
import '@/vs/workbench/api/browser/mainThreadGitHub.js';
import '@/vs/workbench/api/browser/mainThreadWebviewManager.js';
import '@/vs/workbench/api/browser/mainThreadWorkspace.js';
import '@/vs/workbench/api/browser/mainThreadComments.js';
import '@/vs/workbench/api/browser/mainThreadNotebook.js';
import '@/vs/workbench/api/browser/mainThreadNotebookKernels.js';
import '@/vs/workbench/api/browser/mainThreadNotebookDocumentsAndEditors.js';
import '@/vs/workbench/api/browser/mainThreadNotebookRenderers.js';
import '@/vs/workbench/api/browser/mainThreadNotebookSaveParticipant.js';
import '@/vs/workbench/api/browser/mainThreadInteractive.js';
import '@/vs/workbench/api/browser/mainThreadTask.js';
import '@/vs/workbench/api/browser/mainThreadLabelService.js';
import '@/vs/workbench/api/browser/mainThreadTunnelService.js';
import '@/vs/workbench/api/browser/mainThreadAuthentication.js';
import '@/vs/workbench/api/browser/mainThreadTimeline.js';
import '@/vs/workbench/api/browser/mainThreadTesting.js';
import '@/vs/workbench/api/browser/mainThreadSecretState.js';
import '@/vs/workbench/api/browser/mainThreadShare.js';
import '@/vs/workbench/api/browser/mainThreadProfileContentHandlers.js';
import '@/vs/workbench/api/browser/mainThreadDataChannels.js';
import '@/vs/workbench/api/browser/mainThreadMeteredConnection.js';
import '@/vs/workbench/api/browser/mainThreadGitExtensionService.js';
import '@/vs/workbench/api/browser/mainThreadBrowsers.js';

export class ExtensionPoints implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.extensionPoints';

    constructor(
        @IInstantiationService
        private readonly instantiationService: IInstantiationService
    ) {
        // Classes that handle extension points...
        this.instantiationService.createInstance(JSONValidationExtensionPoint);
        this.instantiationService.createInstance(TokenClassificationExtensionPoints);
        this.instantiationService.createInstance(StatusBarItemsExtensionPoint);
    }
}

registerWorkbenchContribution2(ExtensionPoints.ID, ExtensionPoints, WorkbenchPhase.BlockStartup);
