/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { toAction } from '@vswork/core/common/actions.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { isWeb } from '@vswork/core/common/platform.js';
import { localize } from '@vswork/core/nls.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { INotificationService, Severity } from '@vswork/platform/notification/common/notification.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import {
    IUserDataAutoSyncService,
    UserDataSyncError,
    UserDataSyncErrorCode
} from '@vswork/platform/userDataSync/common/userDataSync.js';

import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@/vs/workbench/common/contributions.js';
import { IHostService } from '@/vs/workbench/services/host/browser/host.js';
import { SHOW_SYNC_LOG_COMMAND_ID } from '@/vs/workbench/services/userDataSync/common/userDataSync.js';
import { UserDataSyncWorkbenchContribution } from '@/vs/workbench/contrib/userDataSync/browser/userDataSync.js';
import { UserDataSyncTrigger } from '@/vs/workbench/contrib/userDataSync/browser/userDataSyncTrigger.js';

class UserDataSyncReportIssueContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.userDataSyncReportIssue';

    constructor(
        @IUserDataAutoSyncService userDataAutoSyncService: IUserDataAutoSyncService,
        @INotificationService
        private readonly notificationService: INotificationService,
        @IProductService private readonly productService: IProductService,
        @ICommandService private readonly commandService: ICommandService,
        @IHostService private readonly hostService: IHostService
    ) {
        super();
        this._register(userDataAutoSyncService.onError((error) => this.onAutoSyncError(error)));
    }

    private onAutoSyncError(error: UserDataSyncError): void {
        switch (error.code) {
            case UserDataSyncErrorCode.LocalTooManyRequests: {
                const message = isWeb
                    ? localize(
                          {
                              key: 'local too many requests - reload',
                              comment: ['Settings Sync is the name of the feature']
                          },
                          'Settings sync is suspended temporarily because the current device is making too many requests. Please reload {0} to resume.',
                          this.productService.nameLong
                      )
                    : localize(
                          {
                              key: 'local too many requests - restart',
                              comment: ['Settings Sync is the name of the feature']
                          },
                          'Settings sync is suspended temporarily because the current device is making too many requests. Please restart {0} to resume.',
                          this.productService.nameLong
                      );
                this.notificationService.notify({
                    severity: Severity.Error,
                    message,
                    actions: {
                        primary: [
                            toAction({
                                id: 'Show Sync Logs',
                                label: localize('show sync logs', 'Show Log'),
                                run: () => this.commandService.executeCommand(SHOW_SYNC_LOG_COMMAND_ID)
                            }),
                            toAction({
                                id: 'Restart',
                                label: isWeb ? localize('reload', 'Reload') : localize('restart', 'Restart'),
                                run: () => this.hostService.restart()
                            })
                        ]
                    }
                });
                return;
            }
            case UserDataSyncErrorCode.TooManyRequests: {
                const operationId = error.operationId
                    ? localize('operationId', 'Operation Id: {0}', error.operationId)
                    : undefined;
                const message = localize(
                    { key: 'server too many requests', comment: ['Settings Sync is the name of the feature'] },
                    'Settings sync is disabled because the current device is making too many requests. Please wait for 10 minutes and turn on sync.'
                );
                this.notificationService.notify({
                    severity: Severity.Error,
                    message: operationId ? `${message} ${operationId}` : message,
                    source: error.operationId
                        ? localize('settings sync', 'Settings Sync. Operation Id: {0}', error.operationId)
                        : undefined,
                    actions: {
                        primary: [
                            toAction({
                                id: 'Show Sync Logs',
                                label: localize('show sync logs', 'Show Log'),
                                run: () => this.commandService.executeCommand(SHOW_SYNC_LOG_COMMAND_ID)
                            })
                        ]
                    }
                });
            }
        }
    }
}

registerWorkbenchContribution2(
    UserDataSyncWorkbenchContribution.ID,
    UserDataSyncWorkbenchContribution,
    WorkbenchPhase.AfterRestored
);
registerWorkbenchContribution2(UserDataSyncTrigger.ID, UserDataSyncTrigger, WorkbenchPhase.Eventually);
registerWorkbenchContribution2(
    UserDataSyncReportIssueContribution.ID,
    UserDataSyncReportIssueContribution,
    WorkbenchPhase.Eventually
);
