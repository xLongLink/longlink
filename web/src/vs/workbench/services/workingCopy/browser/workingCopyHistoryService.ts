/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { ILabelService } from '@vswork/platform/label/common/label.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';

import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { IRemoteAgentService } from '@/vs/workbench/services/remote/common/remoteAgentService.js';
import { IWorkingCopyHistoryService } from '@/vs/workbench/services/workingCopy/common/workingCopyHistory.js';
import { IWorkingCopyHistoryModelOptions, WorkingCopyHistoryService } from '@/vs/workbench/services/workingCopy/common/workingCopyHistoryService.js';

export class BrowserWorkingCopyHistoryService extends WorkingCopyHistoryService {
    constructor(
        @IFileService fileService: IFileService,
        @IRemoteAgentService remoteAgentService: IRemoteAgentService,
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService,
        @IUriIdentityService uriIdentityService: IUriIdentityService,
        @ILabelService labelService: ILabelService,
        @ILogService logService: ILogService,
        @IConfigurationService configurationService: IConfigurationService
    ) {
        super(
            fileService,
            remoteAgentService,
            environmentService,
            uriIdentityService,
            labelService,
            logService,
            configurationService
        );
    }

    protected getModelOptions(): IWorkingCopyHistoryModelOptions {
        return { flushOnChange: true /* because browsers support no long running shutdown */ };
    }
}

// Register Service
registerSingleton(IWorkingCopyHistoryService, BrowserWorkingCopyHistoryService, InstantiationType.Delayed);
