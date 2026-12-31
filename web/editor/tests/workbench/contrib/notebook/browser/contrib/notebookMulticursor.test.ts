/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { ResourceMap } from '@vswork/core/common/map.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { PastePayload } from '@vswork/editor/browser/editorBrowser.js';
import { CursorsController } from '@vswork/editor/common/cursor/cursor.js';
import { Handler, ITriggerEditorOperationEvent } from '@vswork/editor/common/editorCommon.js';

import { NotebookMultiCursorController } from '../../../../../../../src/vs/workbench/contrib/notebook/browser/contrib/multicursor/notebookMulticursor.js';
import { ICellViewModel } from '../../../../../../../src/vs/workbench/contrib/notebook/browser/notebookBrowser.js';

interface TestNotebookMultiCursorController {
    handleEditorOperationEvent(event: ITriggerEditorOperationEvent): void;
}

suite('NotebookMultiCursorController', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('forwards block paste to mirrored cells', () => {
        const anchorCell = new (class extends mock<ICellViewModel>() {
            override readonly handle = 1;
            override readonly uri = URI.parse('test:///notebook/cell1');
        })();
        const mirroredCell = new (class extends mock<ICellViewModel>() {
            override readonly handle = 2;
            override readonly uri = URI.parse('test:///notebook/cell2');
        })();
        const mirroredController = new (mock<CursorsController>())();
        let mirroredIsBlock: boolean | undefined;
        mirroredController.paste = (_eventsCollector, _text, _pasteOnNewLine, _multicursorText, _source, isBlock) => {
            mirroredIsBlock = isBlock;
        };

        const cursorsControllers = new ResourceMap<CursorsController>();
        cursorsControllers.set(mirroredCell.uri, mirroredController);
        const controller: TestNotebookMultiCursorController = Object.assign(
            new (mock<TestNotebookMultiCursorController>())(),
            {
                anchorCell: [anchorCell, { __proto__: null }],
                trackedCells: [{ cellViewModel: anchorCell }, { cellViewModel: mirroredCell }],
                cursorsControllers
            }
        );

        const event: ITriggerEditorOperationEvent = {
            handlerId: Handler.Paste,
            payload: {
                text: 'A\nBC\nD',
                pasteOnNewLine: false,
                multicursorText: ['A', 'BC', 'D'],
                mode: null,
                isBlock: true
            } satisfies PastePayload,
            source: 'keyboard'
        };
        Object.setPrototypeOf(controller, NotebookMultiCursorController.prototype);
        controller.handleEditorOperationEvent(event);

        assert.strictEqual(mirroredIsBlock, true);
    });
});
