/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { CoreEditingCommands, CoreNavigationCommands } from '../../../../../../src/vs/editor/browser/coreCommands.js';
import { Selection } from '../../../../../../src/vs/editor/common/core/selection.js';
import { Handler } from '../../../../../../src/vs/editor/common/editorCommon.js';
import { CursorUndo, CursorUndoRedoController } from '../../../../../../src/vs/editor/contrib/cursorUndo/browser/cursorUndo.js';
import { withTestCodeEditor } from '../../../browser/testCodeEditor.js';

suite('FindController', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    const cursorUndoAction = new CursorUndo();

    test('issue #82535: Edge case with cursorUndo', () => {
        withTestCodeEditor('', {}, (editor) => {
            editor.registerAndInstantiateContribution(CursorUndoRedoController.ID, CursorUndoRedoController);

            // type hello
            editor.trigger('test', Handler.Type, { text: 'hello' });

            // press left
            editor.runCommandSync(CoreNavigationCommands.CursorLeft, {});

            // press Delete
            editor.runCommandSync(CoreEditingCommands.DeleteRight, {});
            assert.deepStrictEqual(editor.getValue(), 'hell');
            assert.deepStrictEqual(editor.getSelections(), [new Selection(1, 5, 1, 5)]);

            // press left
            editor.runCommandSync(CoreNavigationCommands.CursorLeft, {});
            assert.deepStrictEqual(editor.getSelections(), [new Selection(1, 4, 1, 4)]);

            // press Ctrl+U
            cursorUndoAction.run(null!, editor, {});
            assert.deepStrictEqual(editor.getSelections(), [new Selection(1, 5, 1, 5)]);
        });
    });

    test('issue #82535: Edge case with cursorUndo (reverse)', () => {
        withTestCodeEditor('', {}, (editor) => {
            editor.registerAndInstantiateContribution(CursorUndoRedoController.ID, CursorUndoRedoController);

            // type hello
            editor.trigger('test', Handler.Type, { text: 'hell' });
            editor.trigger('test', Handler.Type, { text: 'o' });
            assert.deepStrictEqual(editor.getValue(), 'hello');
            assert.deepStrictEqual(editor.getSelections(), [new Selection(1, 6, 1, 6)]);

            // press Ctrl+U
            cursorUndoAction.run(null!, editor, {});
            assert.deepStrictEqual(editor.getSelections(), [new Selection(1, 6, 1, 6)]);
        });
    });
});
