/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Event } from '@vswork/core/common/event.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import {
    BrowserViewStorageScope,
    browserZoomDefaultIndex,
    IBrowserViewAudience,
    IBrowserViewService,
    IBrowserViewState
} from '@vswork/platform/browserView/common/browserView.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';

import {
    BrowserViewModel,
    createBrowserViewEventEmitters,
    normalizeBrowserViewUrl
} from '../../../../../../src/vs/workbench/contrib/browserView/common/browserView.js';
import { IBrowserZoomService } from '../../../../../../src/vs/workbench/contrib/browserView/common/browserZoomService.js';

suite('BrowserViewModel', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('mirrors workbench-owned events before notifying local consumers without subscribing to IPC', () => {
        const eventStore = store.add(new DisposableStore());
        const emitters = createBrowserViewEventEmitters(eventStore);
        const model = store.add(
            new BrowserViewModel(
                'page',
                { windowId: 1 },
                { type: 'user' },
                undefined,
                createInitialState(BrowserViewStorageScope.Global, []),
                upcastPartial<IBrowserViewService>({
                    destroyBrowserView: async () => {},
                    setBrowserZoomIndex: async () => {}
                }),
                emitters,
                upcastPartial<ITelemetryService>({}),
                upcastPartial<IStorageService>({}),
                upcastPartial<IBrowserZoomService>({
                    getEffectiveZoomIndex: () => browserZoomDefaultIndex,
                    onDidChangeZoom: Event.None
                }),
                upcastPartial<ILogService>({})
            )
        );
        eventStore.add(Event.once(model.onWillDispose)(() => eventStore.dispose()));
        const received: string[] = [];
        const removed = store.add(model.onDidChangeTitle(() => received.push('removed')));
        removed.dispose();
        store.add(model.onDidNavigate(() => received.push(model.url)));
        store.add(model.onDidChangeTitle(() => received.push(model.title)));
        store.add(model.onDidChangeLoadingState(() => received.push(`loading:${model.loading}`)));
        store.add(model.onDidClose(() => received.push('closed')));
        store.add(model.onDidChangeFocus(() => received.push('unexpected focus')));
        store.add(model.onDidPickArea(() => received.push('unexpected area')));
        emitters.onDidNavigate.fire({
            url: 'https://example.com/',
            title: 'initial',
            canGoBack: true,
            canGoForward: false,
            certificateError: undefined
        });
        emitters.onDidChangeTitle.fire({ title: 'Example' });
        emitters.onDidChangeLoadingState.fire({ loading: false });
        emitters.onDidClose.fire();
        model.dispose();
        emitters.onDidChangeTitle.fire({ title: 'after model disposal' });
        assert.deepStrictEqual(
            { received, canGoBack: model.canGoBack, titleAfterDisposal: model.title },
            {
                received: ['https://example.com/', 'Example', 'loading:false', 'closed'],
                canGoBack: true,
                titleAfterDisposal: 'Example'
            }
        );
    });
});

function createInitialState(
    storageScope: BrowserViewStorageScope,
    audiences: IBrowserViewAudience[]
): IBrowserViewState {
    return {
        url: 'https://blocked.example.com/',
        title: '',
        canGoBack: false,
        canGoForward: false,
        loading: false,
        focused: false,
        visible: false,
        isDevToolsOpen: false,
        lastScreenshot: undefined,
        lastFavicon: undefined,
        lastError: undefined,
        certificateError: undefined,
        session: { scope: storageScope },
        storageKeys: {},
        permissions: { origins: {} },
        browserZoomIndex: browserZoomDefaultIndex,
        elementSelectionState: { active: false, options: {} },
        isAreaSelectionActive: false,
        device: undefined,
        audiences
    };
}

suite('normalizeBrowserViewUrl', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('decodes only the drive-letter colon in file URLs', () => {
        assert.deepStrictEqual(
            [
                'file:///c%3A/docs/x.html',
                'file:///C%3a/docs/x.html',
                'file:///c%3A/docs/a%20b%231.html?q=%3A#h%3A',
                'file:///c%3A/docs/report%2520final.html',
                'file:///c%3A/docs/dir%3Afile.html',
                'file:///c:/docs/x.html',
                'file:///home/u/c%3A/x.html',
                'file:///home/u/x.html'
            ].map((url) => normalizeBrowserViewUrl(url, true)),
            [
                'file:///c:/docs/x.html',
                'file:///C:/docs/x.html',
                'file:///c:/docs/a%20b%231.html?q=%3A#h%3A',
                'file:///c:/docs/report%2520final.html',
                'file:///c:/docs/dir%3Afile.html',
                'file:///c:/docs/x.html',
                'file:///home/u/c%3A/x.html',
                'file:///home/u/x.html'
            ]
        );
    });

    test('leaves file URLs unchanged outside Windows', () => {
        assert.deepStrictEqual(
            ['file:///c%3A/docs/x.html', 'file:///c:/docs/x.html'].map((url) => normalizeBrowserViewUrl(url, false)),
            ['file:///c%3A/docs/x.html', 'file:///c:/docs/x.html']
        );
    });

    test('keeps defaulting the scheme', () => {
        assert.deepStrictEqual(
            ['localhost:3000', 'example.com', 'https://example.com'].map((url) => normalizeBrowserViewUrl(url)),
            ['http://localhost:3000', 'http://example.com', 'https://example.com']
        );
    });
});
