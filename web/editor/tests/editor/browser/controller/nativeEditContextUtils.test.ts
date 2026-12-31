/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { mainWindow } from '@vswork/core/browser/window.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { registerTestIframe } from '@vswork/core/tests/browser/testWindow.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';

import { FocusTracker } from '../../../../../src/vs/editor/browser/controller/editContext/native/nativeEditContextUtils.js';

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
