/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '@vswork/core/nls.js';
import { Action2, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { TUNNEL_VIEW_ID } from '@/vs/workbench/services/remote/common/remoteExplorerService.js';
import { IViewsService } from '@/vs/workbench/services/views/common/viewsService.js';
import { RemoteAgentConnectionStatusListener, RemoteMarkers } from '@/vs/workbench/contrib/remote/browser/remote.js';
import { InitialRemoteConnectionHealthContribution } from '@/vs/workbench/contrib/remote/browser/remoteConnectionHealth.js';
import { AutomaticPortForwarding, ForwardedPortsView, PortRestore, TOGGLE_VIEW_ACTION_ID } from '@/vs/workbench/contrib/remote/browser/remoteExplorer.js';
import { RemoteStatusIndicator } from '@/vs/workbench/contrib/remote/browser/remoteIndicator.js';
import { ShowCandidateContribution } from '@/vs/workbench/contrib/remote/browser/showCandidate.js';
import { TunnelFactoryContribution } from '@/vs/workbench/contrib/remote/browser/tunnelFactory.js';

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: TOGGLE_VIEW_ACTION_ID,
                title: localize('remote.togglePortsView', 'Toggle Forwarded Ports View')
            });
        }

        async run(accessor: ServicesAccessor): Promise<void> {
            const viewsService = accessor.get(IViewsService);
            if (viewsService.isViewVisible(TUNNEL_VIEW_ID)) {
                viewsService.closeView(TUNNEL_VIEW_ID);
            } else {
                await viewsService.openView(TUNNEL_VIEW_ID, true);
            }
        }
    }
);

registerWorkbenchContribution2(ShowCandidateContribution.ID, ShowCandidateContribution, WorkbenchPhase.BlockRestore);
registerWorkbenchContribution2(TunnelFactoryContribution.ID, TunnelFactoryContribution, WorkbenchPhase.BlockRestore);
registerWorkbenchContribution2(
    RemoteAgentConnectionStatusListener.ID,
    RemoteAgentConnectionStatusListener,
    WorkbenchPhase.Eventually
);
registerWorkbenchContribution2(RemoteStatusIndicator.ID, RemoteStatusIndicator, WorkbenchPhase.BlockStartup);
registerWorkbenchContribution2(ForwardedPortsView.ID, ForwardedPortsView, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(PortRestore.ID, PortRestore, WorkbenchPhase.Eventually);
registerWorkbenchContribution2(AutomaticPortForwarding.ID, AutomaticPortForwarding, WorkbenchPhase.Eventually);
registerWorkbenchContribution2(RemoteMarkers.ID, RemoteMarkers, WorkbenchPhase.Eventually);
registerWorkbenchContribution2(
    InitialRemoteConnectionHealthContribution.ID,
    InitialRemoteConnectionHealthContribution,
    WorkbenchPhase.AfterRestored
);
