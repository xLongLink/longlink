/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { MockContextKeyService } from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';

import { TestProfileService } from '../../../../../../src/vs/workbench/contrib/testing/common/testProfileService.js';
import { IMainThreadTestController } from '../../../../../../src/vs/workbench/contrib/testing/common/testService.js';
import { ITestRunProfile, TestRunProfileBitset } from '../../../../../../src/vs/workbench/contrib/testing/common/testTypes.js';
import { TestStorageService } from '../../../common/workbenchTestServices.js';

suite('Workbench - TestProfileService', () => {
    let t: TestProfileService;
    const ds = ensureNoDisposablesAreLeakedInTestSuite();
    let idCounter = 0;

    setup(() => {
        idCounter = 0;
        t = ds.add(new TestProfileService(new MockContextKeyService(), ds.add(new TestStorageService())));
    });

    const addProfile = (profile: Partial<ITestRunProfile>) => {
        const p: ITestRunProfile = {
            controllerId: 'ctrlId',
            group: TestRunProfileBitset.Run,
            isDefault: true,
            label: 'profile',
            profileId: idCounter++,
            hasConfigurationHandler: false,
            tag: null,
            supportsContinuousRun: false,
            ...profile
        };

        t.addProfile(upcastPartial<IMainThreadTestController>({ id: 'ctrlId' }), p);
        return p;
    };

    const assertGroupDefaults = (group: TestRunProfileBitset, expected: ITestRunProfile[]) => {
        assert.deepStrictEqual(
            t.getGroupDefaultProfiles(group).map((p) => p.label),
            expected.map((e) => e.label)
        );
    };

    const expectProfiles = (expected: ITestRunProfile[], actual: string[]) => {
        const e = expected.map((e) => e.label).sort();
        const a = actual.sort();
        assert.deepStrictEqual(e, a);
    };

    test('getGroupDefaultProfiles', () => {
        addProfile({ isDefault: true, group: TestRunProfileBitset.Coverage, label: 'a' });
        addProfile({ isDefault: false, group: TestRunProfileBitset.Coverage, label: 'b' });
        addProfile({ isDefault: true, group: TestRunProfileBitset.Run, label: 'c' });
        addProfile({ isDefault: true, group: TestRunProfileBitset.Run, label: 'd', controllerId: '2' });
        addProfile({ isDefault: false, group: TestRunProfileBitset.Run, label: 'e', controllerId: '2' });
        expectProfiles(t.getGroupDefaultProfiles(TestRunProfileBitset.Run), ['c', 'd']);
        expectProfiles(t.getGroupDefaultProfiles(TestRunProfileBitset.Coverage), ['a']);
    });

    suite('setGroupDefaultProfiles', () => {
        test('applies simple changes', () => {
            const p1 = addProfile({ isDefault: false, group: TestRunProfileBitset.Coverage, label: 'a' });
            addProfile({ isDefault: false, group: TestRunProfileBitset.Coverage, label: 'b' });
            const p3 = addProfile({ isDefault: false, group: TestRunProfileBitset.Run, label: 'c' });
            addProfile({ isDefault: false, group: TestRunProfileBitset.Run, label: 'd' });

            t.setGroupDefaultProfiles(TestRunProfileBitset.Run, [p3]);
            assertGroupDefaults(TestRunProfileBitset.Run, [p3]);
            assertGroupDefaults(TestRunProfileBitset.Coverage, [p1]);
        });

        test('syncs labels if same', () => {
            const p1 = addProfile({ isDefault: false, group: TestRunProfileBitset.Coverage, label: 'a' });
            const p2 = addProfile({ isDefault: false, group: TestRunProfileBitset.Coverage, label: 'b' });
            const p3 = addProfile({ isDefault: false, group: TestRunProfileBitset.Run, label: 'a' });
            const p4 = addProfile({ isDefault: false, group: TestRunProfileBitset.Run, label: 'b' });

            t.setGroupDefaultProfiles(TestRunProfileBitset.Run, [p3]);
            assertGroupDefaults(TestRunProfileBitset.Run, [p3]);
            assertGroupDefaults(TestRunProfileBitset.Coverage, [p1]);

            t.setGroupDefaultProfiles(TestRunProfileBitset.Coverage, [p2]);
            assertGroupDefaults(TestRunProfileBitset.Run, [p4]);
            assertGroupDefaults(TestRunProfileBitset.Coverage, [p2]);
        });

        test('does not mess up sync for multiple controllers', () => {
            // ctrl a and b both of have their own labels. ctrl c does not and should be unaffected
            const p1 = addProfile({
                isDefault: false,
                controllerId: 'a',
                group: TestRunProfileBitset.Coverage,
                label: 'a'
            });
            const p2 = addProfile({
                isDefault: false,
                controllerId: 'b',
                group: TestRunProfileBitset.Coverage,
                label: 'b1'
            });
            const p3 = addProfile({
                isDefault: false,
                controllerId: 'b',
                group: TestRunProfileBitset.Coverage,
                label: 'b2'
            });
            const p4 = addProfile({
                isDefault: false,
                controllerId: 'c',
                group: TestRunProfileBitset.Coverage,
                label: 'c1'
            });

            const p5 = addProfile({ isDefault: false, controllerId: 'a', group: TestRunProfileBitset.Run, label: 'a' });
            const p6 = addProfile({
                isDefault: false,
                controllerId: 'b',
                group: TestRunProfileBitset.Run,
                label: 'b1'
            });
            const p7 = addProfile({
                isDefault: false,
                controllerId: 'b',
                group: TestRunProfileBitset.Run,
                label: 'b2'
            });
            const p8 = addProfile({
                isDefault: false,
                controllerId: 'b',
                group: TestRunProfileBitset.Run,
                label: 'b3'
            });

            // same profile on both
            t.setGroupDefaultProfiles(TestRunProfileBitset.Coverage, [p3]);
            assertGroupDefaults(TestRunProfileBitset.Run, [p7]);
            assertGroupDefaults(TestRunProfileBitset.Coverage, [p3]);

            // different profile, other should be unaffected
            t.setGroupDefaultProfiles(TestRunProfileBitset.Run, [p8]);
            assertGroupDefaults(TestRunProfileBitset.Run, [p8]);
            assertGroupDefaults(TestRunProfileBitset.Coverage, [p5]);

            // multiple changes in one go, with unmatched c
            t.setGroupDefaultProfiles(TestRunProfileBitset.Coverage, [p1, p2, p4]);
            assertGroupDefaults(TestRunProfileBitset.Run, [p5, p6, p8]);
            assertGroupDefaults(TestRunProfileBitset.Coverage, [p1, p2, p4]);

            // identity
            t.setGroupDefaultProfiles(TestRunProfileBitset.Run, [p5, p6, p8]);
            assertGroupDefaults(TestRunProfileBitset.Run, [p5, p6, p8]);
            assertGroupDefaults(TestRunProfileBitset.Coverage, [p1, p2, p4]);
        });
    });
});
