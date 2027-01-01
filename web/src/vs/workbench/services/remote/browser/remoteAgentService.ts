/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import * as nls from '@vswork/core/nls.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { Severity } from '@vswork/platform/notification/common/notification.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import {
    IRemoteAuthorityResolverService,
    RemoteAuthorityResolverError
} from '@vswork/platform/remote/common/remoteAuthorityResolver.js';
import { IRemoteSocketFactoryService } from '@vswork/platform/remote/common/remoteSocketFactoryService.js';
import { ISignService } from '@vswork/platform/sign/common/sign.js';

import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@/vs/workbench/common/contributions.js';
import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { IHostService } from '@/vs/workbench/services/host/browser/host.js';
import { IUserDataProfileService } from '@/vs/workbench/services/userDataProfile/common/userDataProfile.js';
import { AbstractRemoteAgentService } from '@/vs/workbench/services/remote/common/abstractRemoteAgentService.js';
import { IRemoteAgentService } from '@/vs/workbench/services/remote/common/remoteAgentService.js';

export class RemoteAgentService extends AbstractRemoteAgentService implements IRemoteAgentService {
    constructor(
        @IRemoteSocketFactoryService
        remoteSocketFactoryService: IRemoteSocketFactoryService,
        @IUserDataProfileService userDataProfileService: IUserDataProfileService,
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService,
        @IProductService productService: IProductService,
        @IRemoteAuthorityResolverService
        remoteAuthorityResolverService: IRemoteAuthorityResolverService,
        @ISignService signService: ISignService,
        @ILogService logService: ILogService
    ) {
        super(
            remoteSocketFactoryService,
            userDataProfileService,
            environmentService,
            productService,
            remoteAuthorityResolverService,
            signService,
            logService
        );
    }
}

class RemoteConnectionFailureNotificationContribution implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.browserRemoteConnectionFailureNotification';

    constructor(
        @IRemoteAgentService remoteAgentService: IRemoteAgentService,
        @IDialogService private readonly _dialogService: IDialogService,
        @IHostService private readonly _hostService: IHostService
    ) {
        // Let's cover the case where connecting to fetch the remote extension info fails
        remoteAgentService.getRawEnvironment().then(undefined, (err: Error) => {
            if (!RemoteAuthorityResolverError.isHandled(err)) {
                this._presentConnectionError(err)?.catch(onUnexpectedError);
            }
        });
    }

    private async _presentConnectionError(err: Error): Promise<void> {
        await this._dialogService.prompt({
            type: Severity.Error,
            message: nls.localize(
                'connectionError',
                'An unexpected error occurred that requires a reload of this page.'
            ),
            detail: nls.localize(
                'connectionErrorDetail',
                'The workbench failed to connect to the server (Error: {0})',
                err ? err.message : ''
            ),
            buttons: [
                {
                    label: nls.localize({ key: 'reload', comment: ['&& denotes a mnemonic'] }, '&&Reload'),
                    run: () => this._hostService.reload()
                }
            ]
        });
    }
}

registerWorkbenchContribution2(
    RemoteConnectionFailureNotificationContribution.ID,
    RemoteConnectionFailureNotificationContribution,
    WorkbenchPhase.BlockRestore
);
