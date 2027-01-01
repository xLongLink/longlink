/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Event } from '@/vs/base/common/event.js';
import { toDisposable } from '@/vs/base/common/lifecycle.js';
import { mock } from '@web/editor/tests/core/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/editor/tests/core/common/utils.js';

import { IViewBadge, IViewDescriptorService, ViewContainerLocation } from '@/vs/workbench/common/views.js';
import { IWebviewService } from '@/vs/workbench/contrib/webview/browser/webview.js';
import { WebviewViewPane } from '@/vs/workbench/contrib/webviewView/browser/webviewViewPane.js';
import { IWebviewViewService } from '@/vs/workbench/contrib/webviewView/browser/webviewViewService.js';
import { IActivityService } from '@/vs/workbench/services/activity/common/activity.js';
import { IViewsService } from '@/vs/workbench/services/views/common/viewsService.js';
import { TestViewsService, workbenchInstantiationService } from '@web/editor/tests/workbench/browser/workbenchTestServices.js';

class TestViewDescriptorService extends mock<IViewDescriptorService>() {
    override readonly onDidChangeLocation = Event.None;

    override getViewLocationById(): ViewContainerLocation {
        return ViewContainerLocation.Sidebar;
    }
}

class TestWebviewViewPane extends WebviewViewPane {
    setBadge(badge: IViewBadge | undefined): void {
        this.updateBadge(badge);
    }
}

suite('WebviewViewPane', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('clears view activity when badge is removed', () => {
        const activityEvents: string[] = [];
        const instantiationService = workbenchInstantiationService(undefined, store);
        instantiationService.stub(IViewDescriptorService, new TestViewDescriptorService());
        instantiationService.stub(
            IActivityService,
            new (class extends mock<IActivityService>() {
                override readonly onDidChangeViewTitleBadge = Event.None;
                override getViewTitleBadge() {
                    return undefined;
                }
                override showViewActivity(viewId: string) {
                    activityEvents.push(`show:${viewId}`);
                    return toDisposable(() => activityEvents.push(`dispose:${viewId}`));
                }
            })()
        );
        instantiationService.stub(IViewsService, new TestViewsService());
        instantiationService.stub(IWebviewService, new (class extends mock<IWebviewService>() {})());
        instantiationService.stub(
            IWebviewViewService,
            new (class extends mock<IWebviewViewService>() {
                override readonly onNewResolverRegistered = Event.None;
            })()
        );

        const pane = store.add(
            instantiationService.createInstance(TestWebviewViewPane, {
                id: 'testWebviewView',
                title: 'Test Webview View'
            })
        );

        pane.setBadge({ value: 1, tooltip: 'Test badge' });
        pane.setBadge(undefined);

        assert.deepStrictEqual(activityEvents, ['show:testWebviewView', 'dispose:testWebviewView']);
    });
});
