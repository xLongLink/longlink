import * as assert from 'assert';

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { ICellViewModel } from '../../../../../../src/vs/workbench/contrib/notebook/browser/notebookBrowser.js';
import { NotebookCellLayoutManager } from '../../../../../../src/vs/workbench/contrib/notebook/browser/notebookCellLayoutManager.js';
import { NotebookEditorWidget } from '../../../../../../src/vs/workbench/contrib/notebook/browser/notebookEditorWidget.js';
import { INotebookCellList } from '../../../../../../src/vs/workbench/contrib/notebook/browser/view/notebookRenderingCommon.js';
import { NotebookViewModel } from '../../../../../../src/vs/workbench/contrib/notebook/browser/viewModel/notebookViewModelImpl.js';
import { INotebookLoggingService } from '../../../../../../src/vs/workbench/contrib/notebook/common/notebookLoggingService.js';
import { ICellRange } from '../../../../../../src/vs/workbench/contrib/notebook/common/notebookRange.js';

suite('NotebookCellLayoutManager', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    const mockCellViewModel = () => {
        return { handle: 'cell1' } as unknown as ICellViewModel;
    };

    class MockList implements Pick<
        INotebookCellList,
        'getViewIndex' | 'elementHeight' | 'inRenderingTransaction' | 'updateElementHeight2'
    > {
        private _height = new Map<ICellViewModel, number>();
        getViewIndex(cell: ICellViewModel) {
            return this.cells.indexOf(cell) < 0 ? undefined : this.cells.indexOf(cell);
        }
        elementHeight(cell: ICellViewModel) {
            return this._height.get(cell) ?? 100;
        }
        inRenderingTransaction = false;
        updateElementHeight2(cell: ICellViewModel, height: number) {
            this._height.set(cell, height);
        }
        getViewIndexCalled = false;
        cells: ICellViewModel[] = [];
    }
    class MockLoggingService implements INotebookLoggingService {
        readonly _serviceBrand: undefined;
        debug() {}
        info() {}
        warn() {}
        error() {}
        trace() {}
    }
    class MockNotebookWidget implements Pick<
        NotebookEditorWidget,
        'viewModel' | 'hasEditorFocus' | 'getAbsoluteTopOfElement' | 'getLength' | 'visibleRanges' | 'getDomNode'
    > {
        viewModel: NotebookViewModel | undefined = {
            hasCell: (_cell: ICellViewModel) => true,
            getCellIndex: () => 0
        } as unknown as NotebookViewModel;
        hasEditorFocus() {
            return true;
        }
        getAbsoluteTopOfElement() {
            return 0;
        }
        getLength() {
            return 1;
        }
        visibleRanges: ICellRange[] = [{ start: 0, end: 0 }];
        getDomNode(): HTMLElement {
            return { style: { height: '100px' } } as HTMLElement;
        }
    }

    test('should update cell height', () => {
        const cell = mockCellViewModel();
        const cell2 = mockCellViewModel();
        const list = new MockList();
        list.cells.push(cell);
        list.cells.push(cell2);
        const widget = new MockNotebookWidget();
        const mgr = store.add(
            new NotebookCellLayoutManager(
                widget as unknown as NotebookEditorWidget,
                list as unknown as INotebookCellList,
                new MockLoggingService()
            )
        );
        Promise.resolve(mgr.layoutNotebookCell(cell, 200)).catch(onUnexpectedError);
        Promise.resolve(mgr.layoutNotebookCell(cell2, 200)).catch(onUnexpectedError);
        assert.strictEqual(list.elementHeight(cell), 200);
        assert.strictEqual(list.elementHeight(cell2), 200);
    });

    test('should schedule updates if already in a rendering transaction', async () => {
        const cell = mockCellViewModel();
        const cell2 = mockCellViewModel();
        const list = new MockList();
        list.inRenderingTransaction = true;
        list.cells.push(cell);
        list.cells.push(cell2);
        const widget = new MockNotebookWidget();
        const mgr = store.add(
            new NotebookCellLayoutManager(
                widget as unknown as NotebookEditorWidget,
                list as unknown as INotebookCellList,
                new MockLoggingService()
            )
        );

        const promise = mgr.layoutNotebookCell(cell, 200);
        Promise.resolve(mgr.layoutNotebookCell(cell2, 200)).catch(onUnexpectedError);
        assert.strictEqual(list.elementHeight(cell), 100);
        assert.strictEqual(list.elementHeight(cell2), 100);
        list.inRenderingTransaction = false;

        await promise;

        assert.strictEqual(list.elementHeight(cell), 200);
        assert.strictEqual(list.elementHeight(cell2), 200);
    });

    test('should not update if cell is hidden', async () => {
        const cell = mockCellViewModel();
        const list = new MockList();
        const widget = new MockNotebookWidget();
        const mgr = store.add(
            new NotebookCellLayoutManager(
                widget as unknown as NotebookEditorWidget,
                list as unknown as INotebookCellList,
                new MockLoggingService()
            )
        );
        await mgr.layoutNotebookCell(cell, 200);
        assert.strictEqual(list.elementHeight(cell), 100);
    });

    test('should not update if height is unchanged', async () => {
        const cell = mockCellViewModel();
        const list = new MockList();
        list.cells.push(cell);
        const widget = new MockNotebookWidget();
        const mgr = store.add(
            new NotebookCellLayoutManager(
                widget as unknown as NotebookEditorWidget,
                list as unknown as INotebookCellList,
                new MockLoggingService()
            )
        );
        await mgr.layoutNotebookCell(cell, 100);
        assert.strictEqual(list.elementHeight(cell), 100);
    });
});
