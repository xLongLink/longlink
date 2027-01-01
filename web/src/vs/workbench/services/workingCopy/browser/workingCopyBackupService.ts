/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { joinPath } from '@vswork/core/common/resources.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { IBrowserWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/browser/environmentService.js';
import { IWorkingCopyBackupService } from '@/vs/workbench/services/workingCopy/common/workingCopyBackup.js';
import { WorkingCopyBackupService } from '@/vs/workbench/services/workingCopy/common/workingCopyBackupService.js';
import { BrowserWorkingCopyBackupTracker } from '@/vs/workbench/services/workingCopy/browser/workingCopyBackupTracker.js';

export class BrowserWorkingCopyBackupService extends WorkingCopyBackupService {
    constructor(
        @IWorkspaceContextService contextService: IWorkspaceContextService,
        @IBrowserWorkbenchEnvironmentService
        environmentService: IBrowserWorkbenchEnvironmentService,
        @IFileService fileService: IFileService,
        @ILogService logService: ILogService
    ) {
        super(
            environmentService.options?.workspaceRecovery?.root ??
                joinPath(environmentService.userRoamingDataHome, 'Backups', contextService.getWorkspace().id),
            fileService,
            logService
        );
    }
}

// Register Service
registerSingleton(IWorkingCopyBackupService, BrowserWorkingCopyBackupService, InstantiationType.Eager);

// Register Backup Tracker
registerWorkbenchContribution2(
    BrowserWorkingCopyBackupTracker.ID,
    BrowserWorkingCopyBackupTracker,
    WorkbenchPhase.BlockStartup
);
