/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { handleAsync } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';

import { IBrowserViewWorkbenchService } from '@/vs/workbench/contrib/browserView/common/browserView.js';
import { ExtensionHostKind } from '@/vs/workbench/services/extensions/common/extensionHostKind.js';
import { extHostNamedCustomer, IExtHostContext } from '@/vs/workbench/services/extensions/common/extHostCustomers.js';
import { ExtHostContext, MainContext, MainThreadBrowserTunnelProxyShape } from '@/vs/workbench/api/common/extHost.protocol.js';

/**
 * Renderer-side bridge for the browser proxies the local extension host runs,
 * one per remote network browsers use (see {@link IBrowserViewWorkbenchService.registerNetworkProxyProvider}).
 */
@extHostNamedCustomer(MainContext.MainThreadBrowserTunnelProxy)
export class MainThreadBrowserTunnelProxy extends Disposable implements MainThreadBrowserTunnelProxyShape {
    constructor(
        extHostContext: IExtHostContext,
        @IBrowserViewWorkbenchService
        browserViewWorkbenchService: IBrowserViewWorkbenchService
    ) {
        super();
        if (extHostContext.extensionHostKind === ExtensionHostKind.LocalProcess) {
            const proxy = extHostContext.getProxy(ExtHostContext.ExtHostBrowserTunnelProxy);
            this._register(
                browserViewWorkbenchService.registerNetworkProxyProvider({
                    acquire: (authority) => proxy.$acquireNetworkProxy(authority),
                    release: handleAsync((authority) => proxy.$releaseNetworkProxy(authority))
                })
            );
        }
    }
}
