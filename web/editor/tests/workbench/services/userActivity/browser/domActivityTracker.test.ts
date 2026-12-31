/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import * as sinon from 'sinon';

import { DomActivityTracker } from '../../../../../../src/vs/workbench/services/userActivity/browser/domActivityTracker.js';
import { UserActivityService } from '../../../../../../src/vs/workbench/services/userActivity/common/userActivityService.js';

suite('DomActivityTracker', () => {
    let uas: UserActivityService;
    let insta: TestInstantiationService;
    let clock: sinon.SinonFakeTimers;
    const maxTimeToBecomeIdle = 3 * 30_000; // (MIN_INTERVALS_WITHOUT_ACTIVITY + 1) * CHECK_INTERVAL;
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    setup(() => {
        clock = sinon.useFakeTimers();
        insta = store.add(new TestInstantiationService());
        uas = store.add(new UserActivityService(insta));
        store.add(new DomActivityTracker(uas));
    });

    teardown(() => {
        clock.restore();
    });

    test('marks inactive on no input', () => {
        assert.equal(uas.isActive, true);
        clock.tick(maxTimeToBecomeIdle);
        assert.equal(uas.isActive, false);
    });

    test('preserves activity state when active', () => {
        assert.equal(uas.isActive, true);

        const div = 10;
        for (let i = 0; i < div; i++) {
            document.dispatchEvent(new MouseEvent('keydown'));
            clock.tick(maxTimeToBecomeIdle / div);
        }

        assert.equal(uas.isActive, true);
    });

    test('restores active state', () => {
        assert.equal(uas.isActive, true);
        clock.tick(maxTimeToBecomeIdle);
        assert.equal(uas.isActive, false);

        document.dispatchEvent(new MouseEvent('keydown'));
        assert.equal(uas.isActive, true);

        clock.tick(maxTimeToBecomeIdle);
        assert.equal(uas.isActive, false);
    });
});
