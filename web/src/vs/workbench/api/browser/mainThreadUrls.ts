/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { Disposable, IDisposable } from '@vswork/core/common/lifecycle.js';
import { URI, UriComponents } from '@vswork/core/common/uri.js';
import { ExtensionIdentifier } from '@vswork/platform/extensions/common/extensions.js';
import { IOpenURLOptions, IURLService } from '@vswork/platform/url/common/url.js';

import { ITrustedDomainService } from '@/vs/workbench/contrib/url/browser/trustedDomainService.js';
import {
    IExtensionContributedURLHandler,
    IExtensionUrlHandler
} from '@/vs/workbench/services/extensions/browser/extensionUrlHandler.js';
import { extHostNamedCustomer, IExtHostContext } from '@/vs/workbench/services/extensions/common/extHostCustomers.js';
import { ExtHostContext, ExtHostUrlsShape, MainContext, MainThreadUrlsShape } from '@/vs/workbench/api/common/extHost.protocol.js';

class ExtensionUrlHandler implements IExtensionContributedURLHandler {
    constructor(
        private readonly proxy: ExtHostUrlsShape,
        private readonly handle: number,
        readonly extensionId: ExtensionIdentifier,
        readonly extensionDisplayName: string
    ) {}

    async handleURL(uri: URI, _options?: IOpenURLOptions): Promise<boolean> {
        if (!ExtensionIdentifier.equals(this.extensionId, uri.authority)) {
            return false;
        }

        await this.proxy.$handleExternalUri(this.handle, uri);
        return true;
    }
}

@extHostNamedCustomer(MainContext.MainThreadUrls)
export class MainThreadUrls extends Disposable implements MainThreadUrlsShape {
    private readonly proxy: ExtHostUrlsShape;
    private readonly handlers = new Map<number, { extensionId: ExtensionIdentifier; disposable: IDisposable }>();

    constructor(
        context: IExtHostContext,
        @ITrustedDomainService trustedDomainService: ITrustedDomainService,
        @IURLService private readonly urlService: IURLService,
        @IExtensionUrlHandler
        private readonly extensionUrlHandler: IExtensionUrlHandler
    ) {
        super();

        this.proxy = context.getProxy(ExtHostContext.ExtHostUrls);
    }

    $registerUriHandler(handle: number, extensionId: ExtensionIdentifier, extensionDisplayName: string): Promise<void> {
        return asPromise(() => {
            const handler = new ExtensionUrlHandler(this.proxy, handle, extensionId, extensionDisplayName);
            const disposable = this.urlService.registerHandler(handler);

            this.handlers.set(handle, { extensionId, disposable });
            this.extensionUrlHandler.registerExtensionHandler(extensionId, handler);

            return undefined;
        });
    }

    $unregisterUriHandler(handle: number): Promise<void> {
        return asPromise(() => {
            const tuple = this.handlers.get(handle);

            if (!tuple) {
                return undefined;
            }

            const { extensionId, disposable } = tuple;

            this.extensionUrlHandler.unregisterExtensionHandler(extensionId);
            this.handlers.delete(handle);
            disposable.dispose();

            return undefined;
        });
    }

    $createAppUri(uri: UriComponents): Promise<URI> {
        return asPromise(() => {
            return this.urlService.create(uri);
        });
    }

    override dispose(): void {
        super.dispose();

        this.handlers.forEach(({ disposable }) => disposable.dispose());
        this.handlers.clear();
    }
}
