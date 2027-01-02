/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ILogService } from '@/platform/log/common/log.js';

import { IWorkbenchContribution } from '@/workbench/common/contributions.js';
import { IEditorService } from '@/workbench/services/editor/common/editorService.js';
import { IBrowserWorkbenchEnvironmentService } from '@/workbench/services/environment/browser/environmentService.js';
import { IFilesConfigurationService } from '@/workbench/services/filesConfiguration/common/filesConfigurationService.js';
import { ILifecycleService, ShutdownReason } from '@/workbench/services/lifecycle/common/lifecycle.js';
import { IWorkingCopyBackupService } from '@/workbench/services/workingCopy/common/workingCopyBackup.js';
import { WorkingCopyBackupTracker } from '@/workbench/services/workingCopy/common/workingCopyBackupTracker.js';
import { IWorkingCopyEditorService } from '@/workbench/services/workingCopy/common/workingCopyEditorService.js';
import { IWorkingCopyService } from '@/workbench/services/workingCopy/common/workingCopyService.js';

export class BrowserWorkingCopyBackupTracker extends WorkingCopyBackupTracker implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.browserWorkingCopyBackupTracker';

    constructor(
        @IWorkingCopyBackupService
        workingCopyBackupService: IWorkingCopyBackupService,
        @IFilesConfigurationService
        filesConfigurationService: IFilesConfigurationService,
        @IWorkingCopyService workingCopyService: IWorkingCopyService,
        @ILifecycleService lifecycleService: ILifecycleService,
        @ILogService logService: ILogService,
        @IWorkingCopyEditorService
        workingCopyEditorService: IWorkingCopyEditorService,
        @IEditorService editorService: IEditorService,
        @IBrowserWorkbenchEnvironmentService environmentService: IBrowserWorkbenchEnvironmentService
    ) {
        super(
            workingCopyBackupService,
            workingCopyService,
            logService,
            lifecycleService,
            filesConfigurationService,
            workingCopyEditorService,
            editorService,
            environmentService?.options?.workspaceRecovery?.onDidReconnect
        );
    }

    protected onFinalBeforeShutdown(_reason: ShutdownReason): boolean {
        // Web: we cannot perform long running in the shutdown phase
        // As such we need to check sync if there are any modified working
        // copies that have not been backed up yet and then prevent the
        // shutdown if that is the case.

        const modifiedWorkingCopies = this.workingCopyService.modifiedWorkingCopies;
        if (!modifiedWorkingCopies.length) {
            return false; // nothing modified: no veto
        }

        if (!this.filesConfigurationService.isHotExitEnabled) {
            return true; // modified without backup: veto
        }

        for (const modifiedWorkingCopy of modifiedWorkingCopies) {
            if (
                !this.workingCopyBackupService.hasBackupSync(
                    modifiedWorkingCopy,
                    this.getContentVersion(modifiedWorkingCopy)
                )
            ) {
                this.logService.warn('Unload veto: pending backups');

                return true; // modified without backup: veto
            }
        }

        return false; // modified and backed up: no veto
    }
}
