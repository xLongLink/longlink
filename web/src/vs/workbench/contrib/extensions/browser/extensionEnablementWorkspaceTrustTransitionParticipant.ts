/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { localize } from '@vswork/core/nls.js';
import {
    IWorkspaceTrustEnablementService,
    IWorkspaceTrustManagementService,
    IWorkspaceTrustTransitionParticipant
} from '@vswork/platform/workspace/common/workspaceTrust.js';

import { IWorkbenchContribution } from '@/vs/workbench/common/contributions.js';
import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { IWorkbenchExtensionEnablementService } from '@/vs/workbench/services/extensionManagement/common/extensionManagement.js';
import { IExtensionService } from '@/vs/workbench/services/extensions/common/extensions.js';
import { IHostService } from '@/vs/workbench/services/host/browser/host.js';

export class ExtensionEnablementWorkspaceTrustTransitionParticipant
    extends Disposable
    implements IWorkbenchContribution
{
    static readonly ID = 'workbench.contrib.extensionEnablementWorkspaceTrustTransitionParticipant';

    constructor(
        @IExtensionService extensionService: IExtensionService,
        @IHostService hostService: IHostService,
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService,
        @IWorkbenchExtensionEnablementService
        extensionEnablementService: IWorkbenchExtensionEnablementService,
        @IWorkspaceTrustEnablementService
        workspaceTrustEnablementService: IWorkspaceTrustEnablementService,
        @IWorkspaceTrustManagementService
        workspaceTrustManagementService: IWorkspaceTrustManagementService
    ) {
        super();

        if (workspaceTrustEnablementService.isWorkspaceTrustEnabled()) {
            // The extension enablement participant will be registered only after the
            // workspace trust state has been initialized. There is no need to execute
            // the participant as part of the initialization process, as the workspace
            // trust state is initialized before starting the extension host.
            workspaceTrustManagementService.workspaceTrustInitialized
                .then(() => {
                    const workspaceTrustTransitionParticipant =
                        new (class implements IWorkspaceTrustTransitionParticipant {
                            async participate(trusted: boolean): Promise<void> {
                                if (trusted) {
                                    // Untrusted -> Trusted
                                    await extensionEnablementService.updateExtensionsEnablementsWhenWorkspaceTrustChanges();
                                } else {
                                    // Trusted -> Untrusted
                                    if (environmentService.remoteAuthority) {
                                        hostService.reload()?.catch(onUnexpectedError);
                                    } else {
                                        const stopped = await extensionService.stopExtensionHosts(
                                            localize('restartExtensionHost.reason', 'Changing workspace trust')
                                        );
                                        await extensionEnablementService.updateExtensionsEnablementsWhenWorkspaceTrustChanges();
                                        if (stopped) {
                                            extensionService.startExtensionHosts()?.catch(onUnexpectedError);
                                        }
                                    }
                                }
                            }
                        })();

                    // Execute BEFORE the workspace trust transition completes
                    this._register(
                        workspaceTrustManagementService.addWorkspaceTrustTransitionParticipant(
                            workspaceTrustTransitionParticipant
                        )
                    );
                })
                .catch(onUnexpectedError);
        }
    }
}
