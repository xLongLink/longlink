import assert from 'assert';

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { asPromise } from '@vswork/core/common/async.js';
import { isDefined } from '@vswork/core/common/types.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { TextEdit, TextReplacement } from '../../../../../../src/vs/editor/common/core/edits/textEdit.js';
import { Position } from '../../../../../../src/vs/editor/common/core/position.js';
import { Range } from '../../../../../../src/vs/editor/common/core/range.js';
import { getSecondaryEdits } from '../../../../../../src/vs/editor/contrib/inlineCompletions/browser/model/inlineCompletionsModel.js';
import { createTextModel } from '../../../common/testTextModel.js';

suite('getSecondaryEdits', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('preserves a common prefix containing a surrogate pair', () => {
        const textModel = store.add(createTextModel('😀a\n😀a'));
        const positions = [new Position(1, 4), new Position(2, 4)];
        const primaryEdit = new TextReplacement(new Range(1, 1, 1, 4), '😀ab');
        const secondaryEdits = getSecondaryEdits(textModel, positions, primaryEdit);
        const edit = TextEdit.fromParallelReplacementsUnsorted([primaryEdit, ...secondaryEdits.filter(isDefined)]);

        assert.deepStrictEqual(
            { secondaryEdits, result: edit.applyToString(textModel.getValue()) },
            { secondaryEdits: [new TextReplacement(new Range(2, 4, 2, 4), 'b')], result: '😀ab\n😀ab' }
        );
    });

    test('basic', function () {
        const textModel = createTextModel(['function fib(', 'function fib('].join('\n'));
        const positions = [new Position(1, 14), new Position(2, 14)];
        const primaryEdit = new TextReplacement(new Range(1, 1, 1, 14), 'function fib() {');
        const secondaryEdits = getSecondaryEdits(textModel, positions, primaryEdit);
        assert.deepStrictEqual(secondaryEdits, [new TextReplacement(new Range(2, 14, 2, 14), ') {')]);
        textModel.dispose();
    });

    test('cursor not on same line as primary edit 1', function () {
        return asPromise(() => {
            const textModel = createTextModel(['function fib(', '', 'function fib(', ''].join('\n'));
            const positions = [new Position(2, 1), new Position(4, 1)];
            const primaryEdit = new TextReplacement(
                new Range(1, 1, 2, 1),
                ['function fib() {', '	return 0;', '}'].join('\n')
            );
            const secondaryEdits = getSecondaryEdits(textModel, positions, primaryEdit);
            assert.deepStrictEqual(
                TextEdit.fromParallelReplacementsUnsorted(secondaryEdits.filter(isDefined)).toString(
                    textModel.getValue()
                ),
                '...ction fib(❰\n↦) {\n\t... 0;\n}❱'
            );
            textModel.dispose();
        });
    });

    test('cursor not on same line as primary edit 2', function () {
        const textModel = createTextModel(['class A {', '', 'class B {', '', 'function f() {}'].join('\n'));
        const positions = [new Position(2, 1), new Position(4, 1)];
        const primaryEdit = new TextReplacement(
            new Range(1, 1, 2, 1),
            ['class A {', '	public x: number = 0;', '   public y: number = 0;', '}'].join('\n')
        );
        const secondaryEdits = getSecondaryEdits(textModel, positions, primaryEdit);
        assert.deepStrictEqual(secondaryEdits, [
            new TextReplacement(
                new Range(4, 1, 4, 1),
                ['	public x: number = 0;', '   public y: number = 0;', '}'].join('\n')
            )
        ]);
        textModel.dispose();
    });
});
