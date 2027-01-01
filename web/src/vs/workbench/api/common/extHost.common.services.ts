/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { ILoggerService } from '@vswork/platform/log/common/log.js';

import { ExtHostApiDeprecationService, IExtHostApiDeprecationService } from '@/vs/workbench/api/common/extHostApiDeprecationService.js';
import { ExtHostBrowserTunnelProxy, IExtHostBrowserTunnelProxy } from '@/vs/workbench/api/common/extHostBrowserTunnelProxy.js';
import { ExtHostCommands, IExtHostCommands } from '@/vs/workbench/api/common/extHostCommands.js';
import { ExtHostConfiguration, IExtHostConfiguration } from '@/vs/workbench/api/common/extHostConfiguration.js';
import { ExtHostDataChannels, IExtHostDataChannels } from '@/vs/workbench/api/common/extHostDataChannels.js';
import { ExtHostDecorations, IExtHostDecorations } from '@/vs/workbench/api/common/extHostDecorations.js';
import { ExtHostDocumentsAndEditors, IExtHostDocumentsAndEditors } from '@/vs/workbench/api/common/extHostDocumentsAndEditors.js';
import { ExtHostEditorTabs, IExtHostEditorTabs } from '@/vs/workbench/api/common/extHostEditorTabs.js';
import { IExtHostExtensionLocks } from '@/vs/workbench/api/common/extHostExtensionLock.js';
import { ExtHostExtensionLocks } from '@/vs/workbench/api/common/extHostExtensionLockService.js';
import { ExtHostConsumerFileSystem, IExtHostConsumerFileSystem } from '@/vs/workbench/api/common/extHostFileSystemConsumer.js';
import { ExtHostFileSystemInfo, IExtHostFileSystemInfo } from '@/vs/workbench/api/common/extHostFileSystemInfo.js';
import { ExtHostGitExtensionService, IExtHostGitExtensionService } from '@/vs/workbench/api/common/extHostGitExtensionService.js';
import { ExtHostLocalizationService, IExtHostLocalizationService } from '@/vs/workbench/api/common/extHostLocalizationService.js';
import { ExtHostLoggerService } from '@/vs/workbench/api/common/extHostLoggerService.js';
import { ExtHostManagedSockets, IExtHostManagedSockets } from '@/vs/workbench/api/common/extHostManagedSockets.js';
import { ExtHostMeteredConnection, IExtHostMeteredConnection } from '@/vs/workbench/api/common/extHostMeteredConnection.js';
import { ExtHostOutputService, IExtHostOutputService } from '@/vs/workbench/api/common/extHostOutput.js';
import { ExtHostPower, IExtHostPower } from '@/vs/workbench/api/common/extHostPower.js';
import { ExtHostProgress, IExtHostProgress } from '@/vs/workbench/api/common/extHostProgress.js';
import { ExtHostSearch, IExtHostSearch } from '@/vs/workbench/api/common/extHostSearch.js';
import { ExtHostSecretState, IExtHostSecretState } from '@/vs/workbench/api/common/extHostSecretState.js';
import { ExtHostStorage, IExtHostStorage } from '@/vs/workbench/api/common/extHostStorage.js';
import { IExtHostTask, WorkerExtHostTask } from '@/vs/workbench/api/common/extHostTask.js';
import { IExtHostTerminalService, WorkerExtHostTerminalService } from '@/vs/workbench/api/common/extHostTerminalService.js';
import {
    ExtHostTerminalShellIntegration,
    IExtHostTerminalShellIntegration
} from '@/vs/workbench/api/common/extHostTerminalShellIntegration.js';
import { ExtHostTesting, IExtHostTesting } from '@/vs/workbench/api/common/extHostTesting.js';
import { ExtHostTunnelService, IExtHostTunnelService } from '@/vs/workbench/api/common/extHostTunnelService.js';
import { ExtHostUrls, IExtHostUrlsService } from '@/vs/workbench/api/common/extHostUrls.js';
import {
    ExtHostVariableResolverProviderService,
    IExtHostVariableResolverProvider
} from '@/vs/workbench/api/common/extHostVariableResolverService.js';
import { ExtHostWindow, IExtHostWindow } from '@/vs/workbench/api/common/extHostWindow.js';
import { ExtHostWorkspace, IExtHostWorkspace } from '@/vs/workbench/api/common/extHostWorkspace.js';

registerSingleton(IExtHostLocalizationService, ExtHostLocalizationService, InstantiationType.Delayed);
registerSingleton(ILoggerService, ExtHostLoggerService, InstantiationType.Delayed);
registerSingleton(IExtHostApiDeprecationService, ExtHostApiDeprecationService, InstantiationType.Delayed);
registerSingleton(IExtHostCommands, ExtHostCommands, InstantiationType.Eager);
registerSingleton(IExtHostProgress, ExtHostProgress, InstantiationType.Eager);
registerSingleton(IExtHostConfiguration, ExtHostConfiguration, InstantiationType.Eager);
registerSingleton(IExtHostConsumerFileSystem, ExtHostConsumerFileSystem, InstantiationType.Eager);
registerSingleton(IExtHostTesting, ExtHostTesting, InstantiationType.Eager);
registerSingleton(IExtHostDecorations, ExtHostDecorations, InstantiationType.Eager);
registerSingleton(IExtHostDocumentsAndEditors, ExtHostDocumentsAndEditors, InstantiationType.Eager);
registerSingleton(IExtHostManagedSockets, ExtHostManagedSockets, InstantiationType.Eager);
registerSingleton(IExtHostBrowserTunnelProxy, ExtHostBrowserTunnelProxy, InstantiationType.Eager);
registerSingleton(IExtHostFileSystemInfo, ExtHostFileSystemInfo, InstantiationType.Eager);
registerSingleton(IExtHostOutputService, ExtHostOutputService, InstantiationType.Delayed);
registerSingleton(IExtHostSearch, ExtHostSearch, InstantiationType.Eager);
registerSingleton(IExtHostStorage, ExtHostStorage, InstantiationType.Eager);
registerSingleton(IExtHostTask, WorkerExtHostTask, InstantiationType.Eager);
registerSingleton(IExtHostTerminalService, WorkerExtHostTerminalService, InstantiationType.Eager);
registerSingleton(IExtHostTerminalShellIntegration, ExtHostTerminalShellIntegration, InstantiationType.Eager);
registerSingleton(IExtHostTunnelService, ExtHostTunnelService, InstantiationType.Eager);
registerSingleton(IExtHostWindow, ExtHostWindow, InstantiationType.Eager);
registerSingleton(IExtHostPower, ExtHostPower, InstantiationType.Eager);
registerSingleton(IExtHostUrlsService, ExtHostUrls, InstantiationType.Eager);
registerSingleton(IExtHostWorkspace, ExtHostWorkspace, InstantiationType.Eager);
registerSingleton(IExtHostSecretState, ExtHostSecretState, InstantiationType.Eager);
registerSingleton(IExtHostExtensionLocks, ExtHostExtensionLocks, InstantiationType.Delayed);
registerSingleton(IExtHostEditorTabs, ExtHostEditorTabs, InstantiationType.Eager);
registerSingleton(IExtHostVariableResolverProvider, ExtHostVariableResolverProviderService, InstantiationType.Eager);
registerSingleton(IExtHostDataChannels, ExtHostDataChannels, InstantiationType.Eager);
registerSingleton(IExtHostMeteredConnection, ExtHostMeteredConnection, InstantiationType.Eager);
registerSingleton(IExtHostGitExtensionService, ExtHostGitExtensionService, InstantiationType.Delayed);
