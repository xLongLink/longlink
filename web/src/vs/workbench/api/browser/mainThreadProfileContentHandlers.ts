/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Disposable, DisposableMap, IDisposable } from '@vswork/core/common/lifecycle.js';
import { revive } from '@vswork/core/common/marshalling.js';
import { URI } from '@vswork/core/common/uri.js';

import { extHostNamedCustomer, IExtHostContext } from '@/vs/workbench/services/extensions/common/extHostCustomers.js';
import {
    ISaveProfileResult,
    IUserDataProfileImportExportService
} from '@/vs/workbench/services/userDataProfile/common/userDataProfile.js';
import {
    ExtHostContext,
    ExtHostProfileContentHandlersShape,
    MainContext,
    MainThreadProfileContentHandlersShape
} from '@/vs/workbench/api/common/extHost.protocol.js';

@extHostNamedCustomer(MainContext.MainThreadProfileContentHandlers)
export class MainThreadProfileContentHandlers extends Disposable implements MainThreadProfileContentHandlersShape {
    private readonly proxy: ExtHostProfileContentHandlersShape;

    private readonly registeredHandlers = this._register(new DisposableMap<string, IDisposable>());

    constructor(
        context: IExtHostContext,
        @IUserDataProfileImportExportService
        private readonly userDataProfileImportExportService: IUserDataProfileImportExportService
    ) {
        super();
        this.proxy = context.getProxy(ExtHostContext.ExtHostProfileContentHandlers);
    }

    $registerProfileContentHandler(
        id: string,
        name: string,
        description: string | undefined,
        extensionId: string
    ): Promise<void> {
        return asPromise(() => {
            this.registeredHandlers.set(
                id,
                this.userDataProfileImportExportService.registerProfileContentHandler(id, {
                    name,
                    description,
                    extensionId,
                    saveProfile: async (name: string, content: string, token: CancellationToken) => {
                        const result = await this.proxy.$saveProfile(id, name, content, token);
                        return result ? revive<ISaveProfileResult>(result) : null;
                    },
                    readProfile: async (uri: URI, token: CancellationToken) => {
                        return this.proxy.$readProfile(id, uri, token);
                    }
                })
            );
        });
    }

    $unregisterProfileContentHandler(id: string): Promise<void> {
        return asPromise(() => {
            this.registeredHandlers.deleteAndDispose(id);
        });
    }
}
