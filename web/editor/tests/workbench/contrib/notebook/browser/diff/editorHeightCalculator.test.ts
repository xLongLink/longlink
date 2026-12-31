/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { IReference } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { FontInfo } from '@vswork/editor/common/config/fontInfo.js';
import { DefaultLinesDiffComputer } from '@vswork/editor/common/diff/defaultLinesDiffComputer/defaultLinesDiffComputer.js';
import { IDocumentDiff, IDocumentDiffProviderOptions } from '@vswork/editor/common/diff/documentDiffProvider.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { DiffAlgorithmName, IEditorWorkerService } from '@vswork/editor/common/services/editorWorker.js';
import { IResolvedTextEditorModel, ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import { createTextModel as createTextModelWithText } from '@vswork/editor/tests/common/testTextModel.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';

import { getEditorPadding } from '../../../../../../../src/vs/workbench/contrib/notebook/browser/diff/diffCellEditorOptions.js';
import { HeightOfHiddenLinesRegionInDiffEditor } from '../../../../../../../src/vs/workbench/contrib/notebook/browser/diff/diffElementViewModel.js';
import { DiffEditorHeightCalculatorService } from '../../../../../../../src/vs/workbench/contrib/notebook/browser/diff/editorHeightCalculator.js';

suite('NotebookDiff EditorHeightCalculator', () => {
    ['Hide Unchanged Regions', 'Show Unchanged Regions'].forEach((suiteTitle) => {
        suite(suiteTitle, () => {
            const fontInfo: FontInfo = { lineHeight: 18, fontSize: 18 } as FontInfo;
            const disposables = ensureNoDisposablesAreLeakedInTestSuite();
            let textModelResolver: ITextModelService;
            let editorWorkerService: IEditorWorkerService;
            const original: URI = URI.parse('original');
            const modified: URI = URI.parse('modified');
            let originalModel: ITextModel;
            let modifiedModel: ITextModel;
            const diffComputer = new DefaultLinesDiffComputer();
            let calculator: DiffEditorHeightCalculatorService;
            const hideUnchangedRegions = suiteTitle.startsWith('Hide');
            const configurationService = new TestConfigurationService({
                notebook: { diff: { ignoreMetadata: true } },
                diffEditor: {
                    hideUnchangedRegions: { enabled: hideUnchangedRegions, minimumLineCount: 3, contextLineCount: 3 }
                }
            });

            function createTextModel(lines: string[]): ITextModel {
                return createTextModelWithText(lines.join('\n'));
            }

            setup(() => {
                textModelResolver = new (class extends mock<ITextModelService>() {
                    override createModelReference(resource: URI): Promise<IReference<IResolvedTextEditorModel>> {
                        return asPromise(() => {
                            return {
                                dispose: () => {},
                                object: {
                                    textEditorModel: resource === original ? originalModel : modifiedModel,
                                    getLanguageId: () => 'javascript'
                                } as IResolvedTextEditorModel
                            };
                        });
                    }
                })();
                editorWorkerService = new (class extends mock<IEditorWorkerService>() {
                    override computeDiff(
                        _original: URI,
                        _modified: URI,
                        options: IDocumentDiffProviderOptions,
                        _algorithm: DiffAlgorithmName
                    ): Promise<IDocumentDiff | null> {
                        return asPromise(() => {
                            const originalLines = new Array(originalModel.getLineCount())
                                .fill(0)
                                .map((_, i) => originalModel.getLineContent(i + 1));
                            const modifiedLines = new Array(modifiedModel.getLineCount())
                                .fill(0)
                                .map((_, i) => modifiedModel.getLineContent(i + 1));
                            const result = diffComputer.computeDiff(originalLines, modifiedLines, options);
                            const identical = originalLines.join('') === modifiedLines.join('');

                            return {
                                identical,
                                quitEarly: result.hitTimeout,
                                changes: result.changes,
                                moves: result.moves
                            };
                        });
                    }
                })();
                calculator = new DiffEditorHeightCalculatorService(
                    fontInfo.lineHeight,
                    textModelResolver,
                    editorWorkerService,
                    configurationService
                );
            });

            test('1 original line with change in same line', async () => {
                originalModel = disposables.add(createTextModel(['Hello World']));
                modifiedModel = disposables.add(createTextModel(['Foo Bar']));

                const height = await calculator.diffAndComputeHeight(original, modified);
                const expectedHeight = getExpectedHeight(1, 0);

                assert.strictEqual(height, expectedHeight);
            });

            test('1 original line with insertion of a new line', async () => {
                originalModel = disposables.add(createTextModel(['Hello World']));
                modifiedModel = disposables.add(createTextModel(['Hello World', 'Foo Bar']));

                const height = await calculator.diffAndComputeHeight(original, modified);
                const expectedHeight = getExpectedHeight(2, 0);

                assert.strictEqual(height, expectedHeight);
            });

            test('1 line with update to a line and insert of a new line', async () => {
                originalModel = disposables.add(createTextModel(['Hello World']));
                modifiedModel = disposables.add(createTextModel(['Foo Bar', 'Bar Baz']));

                const height = await calculator.diffAndComputeHeight(original, modified);
                const expectedHeight = getExpectedHeight(2, 0);

                assert.strictEqual(height, expectedHeight);
            });

            test('10 line with update to a line and insert of a new line', async () => {
                originalModel = disposables.add(createTextModel(createLines(10)));
                modifiedModel = disposables.add(createTextModel(createLines(10).concat('Foo Bar')));

                const height = await calculator.diffAndComputeHeight(original, modified);
                const expectedHeight = getExpectedHeight(hideUnchangedRegions ? 4 : 11, hideUnchangedRegions ? 1 : 0);

                assert.strictEqual(height, expectedHeight);
            });

            test('50 lines with updates, deletions and inserts', async () => {
                originalModel = disposables.add(createTextModel(createLines(60)));
                const modifiedLines = createLines(60);
                modifiedLines[3] = 'Foo Bar';
                modifiedLines.splice(7, 3);
                modifiedLines.splice(10, 0, 'Foo Bar1', 'Foo Bar2', 'Foo Bar3');
                modifiedLines.splice(30, 0, '', '');
                modifiedLines.splice(40, 4);
                modifiedLines.splice(50, 0, '1', '2', '3', '4', '5');

                modifiedModel = disposables.add(createTextModel(modifiedLines));

                const height = await calculator.diffAndComputeHeight(original, modified);
                const expectedHeight = getExpectedHeight(hideUnchangedRegions ? 50 : 70, hideUnchangedRegions ? 3 : 0);

                assert.strictEqual(height, expectedHeight);
            });

            function getExpectedHeight(visibleLineCount: number, unchangeRegionsHeight: number): number {
                return (
                    visibleLineCount * fontInfo.lineHeight +
                    getEditorPadding(visibleLineCount).top +
                    getEditorPadding(visibleLineCount).bottom +
                    unchangeRegionsHeight * HeightOfHiddenLinesRegionInDiffEditor
                );
            }

            function createLines(count: number, linePrefix = 'Hello World'): string[] {
                return new Array(count).fill(0).map((_, i) => `${linePrefix} ${i}`);
            }
        });
    });
});
