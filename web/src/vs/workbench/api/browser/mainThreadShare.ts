/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { DisposableMap } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';

import { IShareableItem, IShareProvider, IShareService } from '@/vs/workbench/contrib/share/common/share.js';
import { extHostNamedCustomer, IExtHostContext } from '@/vs/workbench/services/extensions/common/extHostCustomers.js';
import {
    ExtHostContext,
    ExtHostShareShape,
    IDocumentFilterDto,
    MainContext,
    MainThreadShareShape
} from '@/vs/workbench/api/common/extHost.protocol.js';

@extHostNamedCustomer(MainContext.MainThreadShare)
export class MainThreadShare implements MainThreadShareShape {
    private readonly proxy: ExtHostShareShape;
    private providerDisposables = new DisposableMap<number>();

    constructor(
        extHostContext: IExtHostContext,
        @IShareService private readonly shareService: IShareService
    ) {
        this.proxy = extHostContext.getProxy(ExtHostContext.ExtHostShare);
    }

    $registerShareProvider(
        handle: number,
        selector: IDocumentFilterDto[],
        id: string,
        label: string,
        priority: number
    ): void {
        const provider: IShareProvider = {
            id,
            label,
            selector,
            priority,
            provideShare: async (item: IShareableItem) => {
                const result = await this.proxy.$provideShare(handle, item, CancellationToken.None);
                return typeof result === 'string' ? result : URI.revive(result);
            }
        };
        const disposable = this.shareService.registerShareProvider(provider);
        this.providerDisposables.set(handle, disposable);
    }

    $unregisterShareProvider(handle: number): void {
        this.providerDisposables.deleteAndDispose(handle);
    }

    dispose(): void {
        this.providerDisposables.dispose();
    }
}
