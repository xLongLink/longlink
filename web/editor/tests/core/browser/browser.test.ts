/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'assert';

import { isMacintosh, isWindows } from '@/vs/base/common/platform.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/editor/tests/core/common/utils.js';

suite('Browsers', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('all', () => {
        assert(!(isWindows && isMacintosh));
    });
});
