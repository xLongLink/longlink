/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IFileService } from '@/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@/platform/instantiation/common/extensions.js';
import { ILogService } from '@/platform/log/common/log.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/workbench/common/contributions.js';
import { IBrowserWorkbenchEnvironmentService } from '@/workbench/services/environment/browser/environmentService.js';
import { IWorkingCopyBackupService } from '@/workbench/services/workingCopy/common/workingCopyBackup.js';
import { WorkingCopyBackupService } from '@/workbench/services/workingCopy/common/workingCopyBackupService.js';
import { BrowserWorkingCopyBackupTracker } from '@/workbench/services/workingCopy/browser/workingCopyBackupTracker.js';

export class BrowserWorkingCopyBackupService extends WorkingCopyBackupService {
    constructor(
        @IBrowserWorkbenchEnvironmentService
        environmentService: IBrowserWorkbenchEnvironmentService,
        @IFileService fileService: IFileService,
        @ILogService logService: ILogService
    ) {
        super(environmentService.options?.workspaceRecovery?.root, fileService, logService);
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
