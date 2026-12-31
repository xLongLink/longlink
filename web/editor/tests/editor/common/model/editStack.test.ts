/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { Selection } from '../../../../../src/vs/editor/common/core/selection.js';
import { TextChange } from '../../../../../src/vs/editor/common/core/textChange.js';
import { EndOfLineSequence } from '../../../../../src/vs/editor/common/model.js';
import { SingleModelEditStackData } from '../../../../../src/vs/editor/common/model/editStack.js';

suite('EditStack', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('issue #118041: unicode character undo bug', () => {
        const stackData = new SingleModelEditStackData(
            1,
            2,
            EndOfLineSequence.LF,
            EndOfLineSequence.LF,
            [new Selection(10, 2, 10, 2)],
            [new Selection(10, 1, 10, 1)],
            [new TextChange(428, '﻿', 428, '')]
        );

        const buff = stackData.serialize();
        const actual = SingleModelEditStackData.deserialize(buff);

        assert.deepStrictEqual(actual, stackData);
    });
});
