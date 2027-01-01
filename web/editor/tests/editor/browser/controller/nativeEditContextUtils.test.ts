/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { mainWindow } from '@/vs/base/browser/window.js';
import { toDisposable } from '@/vs/base/common/lifecycle.js';
import { registerTestIframe } from '@web/editor/tests/core/browser/testWindow.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/editor/tests/core/common/utils.js';
import { NullLogService } from '@/vs/platform/log/common/log.js';

import { FocusTracker } from '@/vs/editor/browser/controller/editContext/native/nativeEditContextUtils.js';

suite('NativeEditContextUtils', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    test('tracks focus in the DOM node owner document', () => {
        const iframe = document.createElement('iframe');
        document.body.appendChild(iframe);
        disposables.add(
            toDisposable(() => {
                mainWindow.focus();
                iframe.remove();
            })
        );
        disposables.add(registerTestIframe(iframe));

        const target = iframe.contentDocument!.createElement('div');
        target.tabIndex = 0;
        iframe.contentDocument!.body.appendChild(target);

        let focused = false;
        const tracker = disposables.add(new FocusTracker(new NullLogService(), target, (value) => (focused = value)));
        tracker.focus();

        assert.deepStrictEqual(
            {
                activeElement: iframe.contentDocument!.activeElement === target,
                focused,
                trackerFocused: tracker.isFocused
            },
            { activeElement: true, focused: true, trackerFocused: true }
        );
    });
});
