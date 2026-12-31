/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { ICodeEditor } from '../../../../../../src/vs/editor/browser/editorBrowser.js';
import { Position } from '../../../../../../src/vs/editor/common/core/position.js';
import { Selection } from '../../../../../../src/vs/editor/common/core/selection.js';
import { ITextModel } from '../../../../../../src/vs/editor/common/model.js';
import { CodeEditorStateFlag, EditorState } from '../../../../../../src/vs/editor/contrib/editorState/browser/editorState.js';

interface IStubEditorState {
    model?: { uri?: URI; version?: number };
    position?: Position;
    selection?: Selection;
    scroll?: { left?: number; top?: number };
}

suite('Editor Core - Editor State', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    const allFlags =
        CodeEditorStateFlag.Value |
        CodeEditorStateFlag.Selection |
        CodeEditorStateFlag.Position |
        CodeEditorStateFlag.Scroll;

    test('empty editor state should be valid', () => {
        const result = validate({}, {});
        assert.strictEqual(result, true);
    });

    test('different model URIs should be invalid', () => {
        const result = validate(
            { model: { uri: URI.parse('http://test1') } },
            { model: { uri: URI.parse('http://test2') } }
        );

        assert.strictEqual(result, false);
    });

    test('different model versions should be invalid', () => {
        const result = validate({ model: { version: 1 } }, { model: { version: 2 } });

        assert.strictEqual(result, false);
    });

    test('different positions should be invalid', () => {
        const result = validate({ position: new Position(1, 2) }, { position: new Position(2, 3) });

        assert.strictEqual(result, false);
    });

    test('different selections should be invalid', () => {
        const result = validate({ selection: new Selection(1, 2, 3, 4) }, { selection: new Selection(5, 2, 3, 4) });

        assert.strictEqual(result, false);
    });

    test('different scroll positions should be invalid', () => {
        const result = validate({ scroll: { left: 1, top: 2 } }, { scroll: { left: 3, top: 2 } });

        assert.strictEqual(result, false);
    });

    function validate(source: IStubEditorState, target: IStubEditorState) {
        const sourceEditor = createEditor(source);
        const targetEditor = createEditor(target);

        const result = new EditorState(sourceEditor, allFlags).validate(targetEditor);

        return result;
    }

    function createEditor({ model, position, selection, scroll }: IStubEditorState = {}): ICodeEditor {
        const mappedModel = model
            ? new (class extends mock<ITextModel>() {
                  override readonly uri = model?.uri ?? URI.parse('http://dummy.org');
                  override getVersionId = () => model?.version ?? 1;
              })()
            : null;

        return new (class extends mock<ICodeEditor>() {
            override getModel = () => mappedModel;
            override getPosition = () => position ?? null;
            override getSelection = () => selection ?? null;
            override getScrollLeft = () => scroll?.left ?? 0;
            override getScrollTop = () => scroll?.top ?? 0;
        })();
    }
});
