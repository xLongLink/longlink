/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Event } from '@vswork/core/common/event.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ILanguageFeaturesService } from '@vswork/editor/common/services/languageFeatures.js';
import { LanguageFeaturesService } from '@vswork/editor/common/services/languageFeaturesService.js';
import { IMarkerService } from '@vswork/platform/markers/common/markers.js';
import { MarkerService } from '@vswork/platform/markers/common/markerService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { IFileIconTheme, IThemeService } from '@vswork/platform/theme/common/themeService.js';

import { IEditorPaneSelectionChangeEvent } from '../../../../../../../src/vs/workbench/common/editor.js';
import {
    NotebookCellOutline,
    NotebookOutlineCreator
} from '../../../../../../../src/vs/workbench/contrib/notebook/browser/contrib/outline/notebookOutline.js';
import {
    IActiveNotebookEditor,
    INotebookEditorPane
} from '../../../../../../../src/vs/workbench/contrib/notebook/browser/notebookBrowser.js';
import {
    INotebookOutlineEntryFactory,
    NotebookOutlineEntryFactory
} from '../../../../../../../src/vs/workbench/contrib/notebook/browser/viewModel/notebookOutlineEntryFactory.js';
import {
    CellKind,
    IOutputDto,
    NotebookCellMetadata
} from '../../../../../../../src/vs/workbench/contrib/notebook/common/notebookCommon.js';
import { IEditorService } from '../../../../../../../src/vs/workbench/services/editor/common/editorService.js';
import { OutlineTarget } from '../../../../../../../src/vs/workbench/services/outline/browser/outline.js';
import { setupInstantiationService, withTestNotebook } from '../testNotebookEditor.js';

suite('Notebook Outline', function () {
    let disposables: DisposableStore;
    let instantiationService: TestInstantiationService;
    let symbolsCached: boolean;

    teardown(() => disposables.dispose());

    ensureNoDisposablesAreLeakedInTestSuite();

    setup(() => {
        symbolsCached = false;
        disposables = new DisposableStore();
        instantiationService = setupInstantiationService(disposables);
        instantiationService.set(IEditorService, new (class extends mock<IEditorService>() {})());
        instantiationService.set(ILanguageFeaturesService, new LanguageFeaturesService());
        instantiationService.set(IMarkerService, disposables.add(new MarkerService()));
        instantiationService.set(
            IThemeService,
            new (class extends mock<IThemeService>() {
                override onDidFileIconThemeChange = Event.None;
                override getFileIconTheme(): IFileIconTheme {
                    return { hasFileIcons: true, hasFolderIcons: true, hidesExplorerArrows: false };
                }
            })()
        );
    });

    async function withNotebookOutline<R = unknown>(
        cells: [source: string, lang: string, kind: CellKind, output?: IOutputDto[], metadata?: NotebookCellMetadata][],
        target: OutlineTarget,
        callback: (outline: NotebookCellOutline, editor: IActiveNotebookEditor) => R
    ): Promise<R> {
        return withTestNotebook(cells, async (editor) => {
            if (!editor.hasModel()) {
                assert.ok(false, 'MUST have active text editor');
            }
            const notebookEditorPane = new (class extends mock<INotebookEditorPane>() {
                override getControl() {
                    return editor;
                }
                override onDidChangeModel: Event<void> = Event.None;
                override onDidChangeSelection: Event<IEditorPaneSelectionChangeEvent> = Event.None;
            })();

            const testOutlineEntryFactory: NotebookOutlineEntryFactory =
                instantiationService.createInstance(NotebookOutlineEntryFactory);
            testOutlineEntryFactory.cacheSymbols = () =>
                asPromise(() => {
                    symbolsCached = true;
                });
            instantiationService.stub(INotebookOutlineEntryFactory, testOutlineEntryFactory);

            const outline = await instantiationService
                .createInstance(NotebookOutlineCreator)
                .createOutline(notebookEditorPane, target, CancellationToken.None);

            disposables.add(outline!);
            return callback(outline as NotebookCellOutline, editor);
        });
    }

    test('basic', async function () {
        await withNotebookOutline([], OutlineTarget.OutlinePane, (outline) => {
            assert.ok(outline instanceof NotebookCellOutline);
            assert.deepStrictEqual(outline.config.quickPickDataSource.getQuickPickElements(), []);
        });
    });

    test('special characters in heading', async function () {
        await withNotebookOutline(
            [['# Hellö & Hällo', 'md', CellKind.Markup]],
            OutlineTarget.OutlinePane,
            (outline) => {
                assert.ok(outline instanceof NotebookCellOutline);
                assert.deepStrictEqual(outline.config.quickPickDataSource.getQuickPickElements().length, 1);
                assert.deepStrictEqual(
                    outline.config.quickPickDataSource.getQuickPickElements()[0].label,
                    'Hellö & Hällo'
                );
            }
        );

        await withNotebookOutline([['# bo<i>ld</i>', 'md', CellKind.Markup]], OutlineTarget.OutlinePane, (outline) => {
            assert.ok(outline instanceof NotebookCellOutline);
            assert.deepStrictEqual(outline.config.quickPickDataSource.getQuickPickElements().length, 1);
            assert.deepStrictEqual(outline.config.quickPickDataSource.getQuickPickElements()[0].label, 'bold');
        });
    });

    test('Notebook falsely detects "empty cells"', async function () {
        await withNotebookOutline(
            [['  的时代   ', 'md', CellKind.Markup]],
            OutlineTarget.OutlinePane,
            (outline, notebookEditor) => {
                assert.ok(outline instanceof NotebookCellOutline);
                assert.deepStrictEqual(outline.config.quickPickDataSource.getQuickPickElements().length, 1);
                assert.deepStrictEqual(
                    outline.entries[0].label,
                    '的时代',
                    `cell content: ${notebookEditor.cellAt(0).model.getValue()} did not show up correctly in outline label. \n Cell text buffer line 1: ${outline.entries[0].cell.textBuffer.getLineContent(1)}`
                );
                assert.deepStrictEqual(
                    outline.config.quickPickDataSource.getQuickPickElements()[0].label,
                    '的时代',
                    `cell content: ${notebookEditor.cellAt(0).model.getValue()} did not show up correctly in quickpick entry label. \n Cell text buffer line 1: ${outline.entries[0].cell.textBuffer.getLineContent(1)}`
                );
            }
        );

        await withNotebookOutline(
            [['   ', 'md', CellKind.Markup]],
            OutlineTarget.OutlinePane,
            (outline, notebookEditor) => {
                assert.ok(outline instanceof NotebookCellOutline);
                assert.deepStrictEqual(outline.config.quickPickDataSource.getQuickPickElements().length, 1);
                assert.deepStrictEqual(
                    outline.entries[0].label,
                    'empty cell',
                    `cell content: ${notebookEditor.cellAt(0).model.getValue()} did not show up as an empty cell in outline label. \n Cell text buffer line 1: ${outline.entries[0].cell.textBuffer.getLineContent(1)}`
                );
                assert.deepStrictEqual(
                    outline.config.quickPickDataSource.getQuickPickElements()[0].label,
                    'empty cell',
                    `cell content: ${notebookEditor.cellAt(0).model.getValue()} did not show up as an empty cell in quickpick entry label. \n Cell text buffer line 1: ${outline.entries[0].cell.textBuffer.getLineContent(1)}`
                );
            }
        );

        await withNotebookOutline(
            [['+++++[]{}--)(0  ', 'md', CellKind.Markup]],
            OutlineTarget.OutlinePane,
            (outline, notebookEditor) => {
                assert.ok(outline instanceof NotebookCellOutline);
                assert.deepStrictEqual(outline.config.quickPickDataSource.getQuickPickElements().length, 1);
                assert.deepStrictEqual(
                    outline.entries[0].label,
                    '+++++[]{}--)(0',
                    `cell content: ${notebookEditor.cellAt(0).model.getValue()} did not show up correctly in outline label. \n Cell text buffer line 1: ${outline.entries[0].cell.textBuffer.getLineContent(1)}`
                );
                assert.deepStrictEqual(
                    outline.config.quickPickDataSource.getQuickPickElements()[0].label,
                    '+++++[]{}--)(0',
                    `cell content: ${notebookEditor.cellAt(0).model.getValue()} did not show up correctly in quickpick entry label. \n Cell text buffer line 1: ${outline.entries[0].cell.textBuffer.getLineContent(1)}`
                );
            }
        );

        await withNotebookOutline(
            [['+++++[]{}--)(0 Hello **&^ ', 'md', CellKind.Markup]],
            OutlineTarget.OutlinePane,
            (outline, notebookEditor) => {
                assert.ok(outline instanceof NotebookCellOutline);
                assert.deepStrictEqual(outline.config.quickPickDataSource.getQuickPickElements().length, 1);
                assert.deepStrictEqual(
                    outline.entries[0].label,
                    '+++++[]{}--)(0 Hello **&^',
                    `cell content: ${notebookEditor.cellAt(0).model.getValue()} did not show up correctly in outline label. \n Cell text buffer line 1: ${outline.entries[0].cell.textBuffer.getLineContent(1)}`
                );
                assert.deepStrictEqual(
                    outline.config.quickPickDataSource.getQuickPickElements()[0].label,
                    '+++++[]{}--)(0 Hello **&^',
                    `cell content: ${notebookEditor.cellAt(0).model.getValue()} did not show up correctly in quickpick entry label. \n Cell text buffer line 1: ${outline.entries[0].cell.textBuffer.getLineContent(1)}`
                );
            }
        );

        await withNotebookOutline(
            [['!@#$\n Überschrïft', 'md', CellKind.Markup]],
            OutlineTarget.OutlinePane,
            (outline, notebookEditor) => {
                assert.ok(outline instanceof NotebookCellOutline);
                assert.deepStrictEqual(outline.config.quickPickDataSource.getQuickPickElements().length, 1);
                assert.deepStrictEqual(
                    outline.entries[0].label,
                    '!@#$',
                    `cell content: ${notebookEditor.cellAt(0).model.getValue()} did not show up correctly in outline label. \n Cell text buffer line 1: ${outline.entries[0].cell.textBuffer.getLineContent(1)}`
                );
                assert.deepStrictEqual(
                    outline.config.quickPickDataSource.getQuickPickElements()[0].label,
                    '!@#$',
                    `cell content: ${notebookEditor.cellAt(0).model.getValue()} did not show up correctly in quickpick entry label. \n Cell text buffer line 1: ${outline.entries[0].cell.textBuffer.getLineContent(1)}`
                );
            }
        );
    });

    test('Heading text defines entry label', async function () {
        return await withNotebookOutline(
            [['foo\n # h1', 'md', CellKind.Markup]],
            OutlineTarget.OutlinePane,
            (outline) => {
                assert.ok(outline instanceof NotebookCellOutline);
                assert.deepStrictEqual(outline.config.quickPickDataSource.getQuickPickElements().length, 1);
                assert.deepStrictEqual(outline.config.quickPickDataSource.getQuickPickElements()[0].label, 'h1');
            }
        );
    });

    test('Notebook outline ignores markdown headings #115200', async function () {
        await withNotebookOutline([['## h2 \n# h1', 'md', CellKind.Markup]], OutlineTarget.OutlinePane, (outline) => {
            assert.ok(outline instanceof NotebookCellOutline);
            assert.deepStrictEqual(outline.config.quickPickDataSource.getQuickPickElements().length, 2);
            assert.deepStrictEqual(outline.config.quickPickDataSource.getQuickPickElements()[0].label, 'h2');
            assert.deepStrictEqual(outline.config.quickPickDataSource.getQuickPickElements()[1].label, 'h1');
        });

        await withNotebookOutline(
            [
                ['## h2', 'md', CellKind.Markup],
                ['# h1', 'md', CellKind.Markup]
            ],
            OutlineTarget.OutlinePane,
            (outline) => {
                assert.ok(outline instanceof NotebookCellOutline);
                assert.deepStrictEqual(outline.config.quickPickDataSource.getQuickPickElements().length, 2);
                assert.deepStrictEqual(outline.config.quickPickDataSource.getQuickPickElements()[0].label, 'h2');
                assert.deepStrictEqual(outline.config.quickPickDataSource.getQuickPickElements()[1].label, 'h1');
            }
        );
    });

    test('Symbols for goto quickpick are pre-cached', async function () {
        await withNotebookOutline([['a = 1\nb = 2', 'python', CellKind.Code]], OutlineTarget.QuickPick, (outline) => {
            assert.ok(outline instanceof NotebookCellOutline);
            assert.strictEqual(symbolsCached, true);
        });
    });
});
