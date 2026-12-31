/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Event } from '@vswork/core/common/event.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { NullTelemetryService } from '@vswork/platform/telemetry/common/telemetryUtils.js';

import { EditorWorkerService } from '../../../../../../src/vs/editor/browser/services/editorWorkerService.js';
import { IPosition } from '../../../../../../src/vs/editor/common/core/position.js';
import { IRange } from '../../../../../../src/vs/editor/common/core/range.js';
import { DEFAULT_WORD_REGEXP } from '../../../../../../src/vs/editor/common/core/wordHelper.js';
import * as languages from '../../../../../../src/vs/editor/common/languages.js';
import { ILanguageService } from '../../../../../../src/vs/editor/common/languages/language.js';
import { ILanguageConfigurationService } from '../../../../../../src/vs/editor/common/languages/languageConfigurationRegistry.js';
import { EditorWorker } from '../../../../../../src/vs/editor/common/services/editorWebWorker.js';
import { LanguageFeaturesService } from '../../../../../../src/vs/editor/common/services/languageFeaturesService.js';
import { IModelService } from '../../../../../../src/vs/editor/common/services/model.js';
import { ITextResourceConfigurationService } from '../../../../../../src/vs/editor/common/services/textResourceConfiguration.js';
import { CompletionItem } from '../../../../../../src/vs/editor/contrib/suggest/browser/suggest.js';
import { WordDistance } from '../../../../../../src/vs/editor/contrib/suggest/browser/wordDistance.js';
import { createCodeEditorServices, instantiateTestCodeEditor } from '../../../browser/testCodeEditor.js';
import { TestLanguageConfigurationService } from '../../../common/modes/testLanguageConfigurationService.js';
import { instantiateTextModel } from '../../../common/testTextModel.js';

suite('suggest, word distance', function () {
    let distance: WordDistance;
    const disposables = new DisposableStore();

    setup(async function () {
        const languageId = 'bracketMode';

        disposables.clear();
        const instantiationService = createCodeEditorServices(disposables);
        const languageConfigurationService = instantiationService.get(ILanguageConfigurationService);
        const languageService = instantiationService.get(ILanguageService);
        disposables.add(languageService.registerLanguage({ id: languageId }));
        disposables.add(
            languageConfigurationService.register(languageId, {
                brackets: [
                    ['{', '}'],
                    ['[', ']'],
                    ['(', ')']
                ]
            })
        );

        const model = disposables.add(
            instantiateTextModel(
                instantiationService,
                'function abc(aa, ab){\na\n}',
                languageId,
                undefined,
                URI.parse('test:///some.path')
            )
        );
        const editor = disposables.add(instantiateTestCodeEditor(instantiationService, model));
        editor.updateOptions({ suggest: { localityBonus: true } });
        editor.setPosition({ lineNumber: 2, column: 2 });

        const modelService = new (class extends mock<IModelService>() {
            override onModelRemoved = Event.None;
            override getModel(uri: URI) {
                return uri.toString() === model.uri.toString() ? model : null;
            }
        })();

        const service = new (class extends EditorWorkerService {
            private _worker = new EditorWorker();

            constructor() {
                super(
                    modelService,
                    new (class extends mock<ITextResourceConfigurationService>() {})(),
                    new NullLogService(),
                    new TestLanguageConfigurationService(),
                    new LanguageFeaturesService(),
                    null!,
                    NullTelemetryService
                );
                this._worker.$acceptNewModel({
                    url: model.uri.toString(),
                    lines: model.getLinesContent(),
                    EOL: model.getEOL(),
                    versionId: model.getVersionId()
                });
                model.onDidChangeContent((e) => this._worker.$acceptModelChanged(model.uri.toString(), e));
            }
            override computeWordRanges(resource: URI, range: IRange): Promise<{ [word: string]: IRange[] } | null> {
                return this._worker.$computeWordRanges(
                    resource.toString(),
                    range,
                    DEFAULT_WORD_REGEXP.source,
                    DEFAULT_WORD_REGEXP.flags
                );
            }
        })();

        distance = await WordDistance.create(service, editor);

        disposables.add(service);
    });

    teardown(function () {
        disposables.clear();
    });

    ensureNoDisposablesAreLeakedInTestSuite();

    function createSuggestItem(label: string, overwriteBefore: number, position: IPosition): CompletionItem {
        const suggestion: languages.CompletionItem = {
            label,
            range: {
                startLineNumber: position.lineNumber,
                startColumn: position.column - overwriteBefore,
                endLineNumber: position.lineNumber,
                endColumn: position.column
            },
            insertText: label,
            kind: 0
        };
        const container: languages.CompletionList = { suggestions: [suggestion] };
        const provider: languages.CompletionItemProvider = {
            _debugDisplayName: 'test',
            provideCompletionItems() {
                return undefined;
            }
        };
        return new CompletionItem(position, suggestion, container, provider);
    }

    test('Suggest locality bonus can boost current word #90515', function () {
        const pos = { lineNumber: 2, column: 2 };
        const d1 = distance.distance(pos, createSuggestItem('a', 1, pos).completion);
        const d2 = distance.distance(pos, createSuggestItem('aa', 1, pos).completion);
        const d3 = distance.distance(pos, createSuggestItem('ab', 1, pos).completion);

        assert.ok(d1 > d2);
        assert.ok(d2 === d3);
    });
});
