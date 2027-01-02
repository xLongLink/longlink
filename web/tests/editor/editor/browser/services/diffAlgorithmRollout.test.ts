/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { URI } from '@/base/common/uri.js';
import { mock } from '@web/tests/editor/core/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/tests/editor/core/common/utils.js';

import { useDiffPackage } from '@/editor/browser/services/diffAlgorithmRollout.js';
import { ITextResourceConfigurationService } from '@/editor/common/services/textResourceConfiguration.js';

suite('Diff algorithm settings', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('selects the package separately for each resource and caller', () => {
        const first = URI.parse('file:///a.ts');
        const second = URI.parse('file:///b.ts');
        const configuration = new (class extends mock<ITextResourceConfigurationService>() {
            override getValue<T>(resource: URI | undefined, section?: unknown): T {
                if (resource === first) {
                    return (section === 'editor.minimalEdits.useDiffPackage') as T;
                }
                return (section === 'editor.dirtyDiff.useDiffPackage' ? true : undefined) as T;
            }
        })();

        assert.strictEqual(useDiffPackage(configuration, first, 'minimalEdits'), true);
        assert.strictEqual(useDiffPackage(configuration, first, 'dirtyDiff'), false);
        assert.strictEqual(useDiffPackage(configuration, second, 'minimalEdits'), false);
        assert.strictEqual(useDiffPackage(configuration, second, 'dirtyDiff'), true);
    });
});
