/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { Event } from '@vswork/core/common/event.js';
import { Disposable, IDisposable, IReference } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import {
    IBrowserViewEditorOpenOptions,
    IBrowserViewNetwork,
    IBrowserViewNetworkFileSystem
} from '@vswork/platform/browserView/common/browserView.js';
import { CDPEvent, CDPRequest, CDPResponse } from '@vswork/platform/browserView/common/cdp/types.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';

import type { PreferredGroup } from '@/vs/workbench/services/editor/common/editorService.js';
import { BrowserEditorInput, IBrowserEditorInputData } from '@/vs/workbench/contrib/browserView/common/browserEditorInput.js';
import {
    IBrowserViewCDPService,
    IBrowserViewContextualFilter,
    IBrowserViewModel,
    IBrowserViewNetworkProxyProvider,
    IBrowserViewNetworkResolver,
    IBrowserViewNetworkStatus,
    IBrowserViewOpenHandler,
    IBrowserViewWorkbenchCreateOptions,
    IBrowserViewWorkbenchService
} from '@/vs/workbench/contrib/browserView/common/browserView.js';

class WebBrowserViewWorkbenchService implements IBrowserViewWorkbenchService {
    declare readonly _serviceBrand: undefined;

    resolveNetwork(): undefined {
        return undefined;
    }

    getNetworkFileSystem(): IBrowserViewNetworkFileSystem {
        return { scheme: Schemas.vscodeRemote, caseSensitive: true };
    }

    acquireNetwork(): Promise<IReference<undefined>> {
        return asPromise(() => {
            return { object: undefined, dispose: () => {} };
        });
    }

    getNetworkStatus(network: IBrowserViewNetwork): IBrowserViewNetworkStatus {
        return { label: network.authority, connected: false, proxySupported: false };
    }

    readonly onDidChangeNetworkStatus = Event.None;

    registerNetworkResolver(_resolver: IBrowserViewNetworkResolver): IDisposable {
        return Disposable.None;
    }

    registerNetworkProxyProvider(_provider: IBrowserViewNetworkProxyProvider): IDisposable {
        return Disposable.None;
    }

    readonly onDidChangeBrowserViews = Event.None;

    private readonly _known = new Map<string, BrowserEditorInput>();

    getKnownBrowserViews(): Map<string, BrowserEditorInput> {
        return this._known;
    }

    registerContextualFilter(_filter: IBrowserViewContextualFilter): IDisposable {
        return Disposable.None;
    }

    getContextualBrowserViews(): Map<string, BrowserEditorInput> {
        return this._known;
    }

    getPreferredGroup(preferredGroup?: PreferredGroup, _sourceWindowId?: number): Promise<PreferredGroup | undefined> {
        return Promise.resolve(preferredGroup);
    }

    registerOpenHandler(_handler: IBrowserViewOpenHandler): IDisposable {
        return Disposable.None;
    }

    createBrowserView(
        _options: IBrowserViewWorkbenchCreateOptions,
        _editorOpenOptions?: IBrowserViewEditorOpenOptions
    ): Promise<BrowserEditorInput> {
        return Promise.reject(new Error('Integrated Browser is not available in web.'));
    }

    createExternalBrowserView(_initialUrl: string): Promise<IBrowserViewModel> {
        return Promise.reject(new Error('External browser views are not available in web.'));
    }

    getOrCreateLazy(_data: IBrowserEditorInputData): BrowserEditorInput {
        throw new Error('Integrated Browser is not available in web.');
    }

    getBrowserViewModel(_id: string): IBrowserViewModel | undefined {
        return undefined;
    }

    async clearGlobalStorage(): Promise<void> {}
    async clearWorkspaceStorage(): Promise<void> {}
}

class WebBrowserViewCDPService implements IBrowserViewCDPService {
    declare readonly _serviceBrand: undefined;

    createSessionGroup(_browserId: string): Promise<string> {
        return Promise.reject(new Error('Integrated Browser is not available in web.'));
    }

    async destroySessionGroup(_groupId: string): Promise<void> {}

    async sendCDPMessage(_groupId: string, _message: CDPRequest): Promise<void> {}

    onCDPMessage(_groupId: string): Event<CDPResponse | CDPEvent> {
        return Event.None;
    }

    onDidDestroy(_groupId: string): Event<void> {
        return Event.None;
    }
}

registerSingleton(IBrowserViewWorkbenchService, WebBrowserViewWorkbenchService, InstantiationType.Delayed);
registerSingleton(IBrowserViewCDPService, WebBrowserViewCDPService, InstantiationType.Delayed);
