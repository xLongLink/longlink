/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { encodeBase64 } from '@vswork/core/common/buffer.js';
import { Event } from '@vswork/core/common/event.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { URI, UriComponents } from '@vswork/core/common/uri.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';

import { extHostNamedCustomer, IExtHostContext } from '@/vs/workbench/services/extensions/common/extHostCustomers.js';
import { IHostService } from '@/vs/workbench/services/host/browser/host.js';
import { IUserActivityService } from '@/vs/workbench/services/userActivity/common/userActivityService.js';
import {
    ExtHostContext,
    ExtHostWindowShape,
    IOpenUriOptions,
    MainContext,
    MainThreadWindowShape
} from '@/vs/workbench/api/common/extHost.protocol.js';

@extHostNamedCustomer(MainContext.MainThreadWindow)
export class MainThreadWindow implements MainThreadWindowShape {
    private readonly proxy: ExtHostWindowShape;
    private readonly disposables = new DisposableStore();

    constructor(
        extHostContext: IExtHostContext,
        @IHostService private readonly hostService: IHostService,
        @IOpenerService private readonly openerService: IOpenerService,
        @IUserActivityService
        private readonly userActivityService: IUserActivityService
    ) {
        this.proxy = extHostContext.getProxy(ExtHostContext.ExtHostWindow);

        Event.latch(hostService.onDidChangeFocus)(
            this.proxy.$onDidChangeWindowFocus.bind(this.proxy),
            undefined,
            this.disposables
        );
        userActivityService.onDidChangeIsActive(
            this.proxy.$onDidChangeWindowActive.bind(this.proxy),
            undefined,
            this.disposables
        );
        this.registerNativeHandle();
    }

    dispose(): void {
        this.disposables.dispose();
    }

    registerNativeHandle(): void {
        Event.latch(this.hostService.onDidChangeActiveWindow)(
            async (windowId) => {
                const handle = await this.hostService.getNativeWindowHandle(windowId);
                this.proxy.$onDidChangeActiveNativeWindowHandle(handle ? encodeBase64(handle) : undefined);
            },
            this,
            this.disposables
        );
    }

    $getInitialState() {
        return Promise.resolve({ isFocused: this.hostService.hasFocus, isActive: this.userActivityService.isActive });
    }

    async $openUri(
        uriComponents: UriComponents,
        uriString: string | undefined,
        options: IOpenUriOptions
    ): Promise<boolean> {
        const uri = URI.from(uriComponents);
        let target: URI | string;
        if (uriString && URI.parse(uriString).toString() === uri.toString()) {
            // called with string and no transformation happened -> keep string
            target = uriString;
        } else {
            // called with URI or transformed -> use uri
            target = uri;
        }
        return this.openerService.open(target, {
            openExternal: true,
            allowTunneling: options.allowTunneling,
            allowContributedOpeners: options.allowContributedOpeners,
            openToSide: options.openToSide,
            openInModal: options.openInModal
        });
    }

    async $asExternalUri(uriComponents: UriComponents, options: IOpenUriOptions): Promise<UriComponents> {
        const result = await this.openerService.resolveExternalUri(URI.revive(uriComponents), options);
        return result.resolved;
    }
}
