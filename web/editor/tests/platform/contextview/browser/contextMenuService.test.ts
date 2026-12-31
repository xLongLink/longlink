/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { mainWindow } from '@vswork/core/browser/window.js';
import { Action } from '@vswork/core/common/actions.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { IMenuService } from '../../../../../src/vs/platform/actions/common/actions.js';
import { ContextMenuService } from '../../../../../src/vs/platform/contextview/browser/contextMenuService.js';
import { IContextViewDelegate, IContextViewService } from '../../../../../src/vs/platform/contextview/browser/contextView.js';
import { NullTelemetryService } from '../../../../../src/vs/platform/telemetry/common/telemetryUtils.js';
import { MockContextKeyService, MockKeybindingService } from '../../keybinding/common/mockKeybindingService.js';
import { TestNotificationService } from '../../notification/common/testNotificationService.js';

suite('ContextMenuService', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('emits visibility events only when a context menu is rendered', () => {
        const views: IContextViewDelegate[] = [];
        const contextViewService = upcastPartial<IContextViewService>({
            showContextView: (delegate) => {
                views.push(delegate);
                return { close: () => delegate.onHide?.() };
            }
        });
        const service = store.add(
            new ContextMenuService(
                NullTelemetryService,
                new TestNotificationService(),
                contextViewService,
                new MockKeybindingService(),
                new (class extends mock<IMenuService>() {})(),
                new MockContextKeyService()
            )
        );
        let showCount = 0;
        let hideCount = 0;
        store.add(service.onDidShowContextMenu(() => showCount++));
        store.add(service.onDidHideContextMenu(() => hideCount++));

        service.showContextMenu({ getAnchor: () => mainWindow.document.body, getActions: () => [] });
        const afterEmptyMenu = { showCount, hideCount, viewCount: views.length };
        const action = store.add(new Action('test', 'Test'));
        service.showContextMenu({ getAnchor: () => mainWindow.document.body, getActions: () => [action] });
        const afterRenderedMenu = { showCount, hideCount, viewCount: views.length };
        views[0].onHide?.();

        assert.deepStrictEqual(
            { afterEmptyMenu, afterRenderedMenu, afterHide: { showCount, hideCount } },
            {
                afterEmptyMenu: { showCount: 0, hideCount: 0, viewCount: 0 },
                afterRenderedMenu: { showCount: 1, hideCount: 0, viewCount: 1 },
                afterHide: { showCount: 1, hideCount: 1 }
            }
        );
    });
});
