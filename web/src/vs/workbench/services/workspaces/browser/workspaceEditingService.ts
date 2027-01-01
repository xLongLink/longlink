/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '@/vs/base/common/uri.js';
import { ICommandService } from '@/vs/platform/commands/common/commands.js';
import { IDialogService, IFileDialogService } from '@/vs/platform/dialogs/common/dialogs.js';
import { IFileService } from '@/vs/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';
import { ILogService } from '@/vs/platform/log/common/log.js';
import { INotificationService } from '@/vs/platform/notification/common/notification.js';
import { IUriIdentityService } from '@/vs/platform/uriIdentity/common/uriIdentity.js';
import { IUserDataProfilesService } from '@/vs/platform/userDataProfile/common/userDataProfile.js';
import { IWorkspaceFolderLocationService } from '@/vs/platform/workspace/common/folderLocations.js';
import { IWorkspaceContextService, toWorkspaceIdentifier } from '@/vs/platform/workspace/common/workspace.js';
import {
    IWorkspaceTrustEnablementService,
    IWorkspaceTrustManagementService
} from '@/vs/platform/workspace/common/workspaceTrust.js';
import { IWorkspacesService } from '@/vs/platform/workspaces/common/workspaces.js';

import {
    IEditableWorkspaceContextService,
    IWorkbenchConfigurationService
} from '@/vs/workbench/services/configuration/common/configuration.js';
import { IJSONEditingService } from '@/vs/workbench/services/configuration/common/jsonEditing.js';
import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { IHostService } from '@/vs/workbench/services/host/browser/host.js';
import { ITextFileService } from '@/vs/workbench/services/textfile/common/textfiles.js';
import { IUserDataProfileService } from '@/vs/workbench/services/userDataProfile/common/userDataProfile.js';
import { IWorkspaceEditingService } from '@/vs/workbench/services/workspaces/common/workspaceEditing.js';
import { AbstractWorkspaceEditingService } from '@/vs/workbench/services/workspaces/browser/abstractWorkspaceEditingService.js';

export class BrowserWorkspaceEditingService extends AbstractWorkspaceEditingService {
    constructor(
        @IJSONEditingService jsonEditingService: IJSONEditingService,
        @IWorkspaceContextService contextService: IEditableWorkspaceContextService,
        @IWorkbenchConfigurationService
        configurationService: IWorkbenchConfigurationService,
        @INotificationService notificationService: INotificationService,
        @ICommandService commandService: ICommandService,
        @IFileService fileService: IFileService,
        @ITextFileService textFileService: ITextFileService,
        @IWorkspacesService workspacesService: IWorkspacesService,
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService,
        @IFileDialogService fileDialogService: IFileDialogService,
        @IDialogService dialogService: IDialogService,
        @IHostService hostService: IHostService,
        @IUriIdentityService uriIdentityService: IUriIdentityService,
        @IWorkspaceTrustManagementService
        workspaceTrustManagementService: IWorkspaceTrustManagementService,
        @IUserDataProfilesService userDataProfilesService: IUserDataProfilesService,
        @IUserDataProfileService userDataProfileService: IUserDataProfileService,
        @ILogService logService: ILogService,
        @IWorkspaceFolderLocationService
        workspaceFolderLocationService: IWorkspaceFolderLocationService,
        @IWorkspaceTrustEnablementService
        workspaceTrustEnablementService: IWorkspaceTrustEnablementService
    ) {
        super(
            jsonEditingService,
            contextService,
            configurationService,
            notificationService,
            commandService,
            fileService,
            textFileService,
            workspacesService,
            environmentService,
            fileDialogService,
            dialogService,
            hostService,
            uriIdentityService,
            workspaceTrustManagementService,
            userDataProfilesService,
            userDataProfileService,
            logService,
            workspaceFolderLocationService,
            workspaceTrustEnablementService
        );
    }

    async enterWorkspace(workspaceUri: URI): Promise<void> {
        const oldWorkspace = toWorkspaceIdentifier(this.contextService.getWorkspace());
        const result = await this.doEnterWorkspace(workspaceUri);
        if (result) {
            // Fire event to allow participants to join
            // and possibly migrate data into this workspace
            await this.fireDidEnterWorkspace(oldWorkspace, result.workspace);

            // Open workspace in same window
            await this.hostService.openWindow([{ workspaceUri }], { forceReuseWindow: true });
        }
    }
}

registerSingleton(IWorkspaceEditingService, BrowserWorkspaceEditingService, InstantiationType.Delayed);
