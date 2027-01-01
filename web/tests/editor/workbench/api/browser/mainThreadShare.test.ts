/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { toDisposable } from '@/vs/base/common/lifecycle.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/tests/editor/core/common/utils.js';

import { MainThreadShare } from '@/vs/workbench/api/browser/mainThreadShare.js';
import { IShareProvider, IShareService } from '@/vs/workbench/contrib/share/common/share.js';
import { mock } from '@web/tests/editor/workbench/common/workbenchTestServices.js';
import { SingleProxyRPCProtocol } from '@web/tests/editor/workbench/api/common/testRPCProtocol.js';

suite('MainThreadShare', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('disposes share provider registrations when they are unregistered', () => {
        let registrationDisposed = false;
        const shareService = new (class extends mock<IShareService>() {
            override registerShareProvider(_provider: IShareProvider) {
                return toDisposable(() => (registrationDisposed = true));
            }
        })();
        const extHostContext = SingleProxyRPCProtocol({});
        const service = store.add(new MainThreadShare(extHostContext, shareService));

        service.$registerShareProvider(1, [], 'test', 'Test', 1);
        service.$unregisterShareProvider(1);

        assert.strictEqual(registrationDisposed, true);
    });
});
