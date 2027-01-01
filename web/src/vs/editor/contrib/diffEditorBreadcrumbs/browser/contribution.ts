/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { compareBy, numberComparator, reverseOrder } from '@vswork/core/common/arrays.js';
import { handleAsync } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import {
    autorunWithStore,
    IReader,
    observableSignalFromEvent,
    observableValue
} from '@vswork/core/common/observable.js';

import {
    HideUnchangedRegionsFeature,
    IDiffEditorBreadcrumbsSource
} from '@/vs/editor/browser/widget/diffEditor/features/hideUnchangedRegionsFeature.js';
import { DisposableCancellationTokenSource } from '@/vs/editor/browser/widget/diffEditor/utils.js';
import { LineRange } from '@/vs/editor/common/core/ranges/lineRange.js';
import { SymbolKind } from '@/vs/editor/common/languages.js';
import { ITextModel } from '@/vs/editor/common/model.js';
import { ILanguageFeaturesService } from '@/vs/editor/common/services/languageFeatures.js';
import { IOutlineModelService, OutlineModel } from '@/vs/editor/contrib/documentSymbols/browser/outlineModel.js';

class DiffEditorBreadcrumbsSource extends Disposable implements IDiffEditorBreadcrumbsSource {
    private readonly _currentModel = observableValue<OutlineModel | undefined>(this, undefined);

    constructor(
        private readonly _textModel: ITextModel,
        @ILanguageFeaturesService
        private readonly _languageFeaturesService: ILanguageFeaturesService,
        @IOutlineModelService
        private readonly _outlineModelService: IOutlineModelService
    ) {
        super();

        const documentSymbolProviderChanged = observableSignalFromEvent(
            'documentSymbolProvider.onDidChange',
            this._languageFeaturesService.documentSymbolProvider.onDidChange
        );

        const textModelChanged = observableSignalFromEvent(
            '_textModel.onDidChangeContent',
            Event.debounce<void>(
                (listener) => this._textModel.onDidChangeContent(() => listener()),
                () => undefined,
                100
            )
        );

        this._register(
            autorunWithStore(
                handleAsync(async (reader, store) => {
                    documentSymbolProviderChanged.read(reader);
                    textModelChanged.read(reader);

                    const src = store.add(new DisposableCancellationTokenSource());
                    const model = await this._outlineModelService.getOrCreate(this._textModel, src.token);
                    if (store.isDisposed) {
                        return;
                    }

                    this._currentModel.set(model, undefined);
                })
            )
        );
    }

    public getBreadcrumbItems(
        startRange: LineRange,
        reader: IReader
    ): { name: string; kind: SymbolKind; startLineNumber: number }[] {
        const m = this._currentModel.read(reader);
        if (!m) {
            return [];
        }
        const symbols = m
            .asListOfDocumentSymbols()
            .filter((s) => startRange.contains(s.range.startLineNumber) && !startRange.contains(s.range.endLineNumber));
        symbols.sort(reverseOrder(compareBy((s) => s.range.endLineNumber - s.range.startLineNumber, numberComparator)));
        return symbols.map((s) => ({ name: s.name, kind: s.kind, startLineNumber: s.range.startLineNumber }));
    }

    public getAt(lineNumber: number, reader: IReader): { name: string; kind: SymbolKind; startLineNumber: number }[] {
        const m = this._currentModel.read(reader);
        if (!m) {
            return [];
        }
        const symbols = m
            .asListOfDocumentSymbols()
            .filter((s) => new LineRange(s.range.startLineNumber, s.range.endLineNumber).contains(lineNumber));
        if (symbols.length === 0) {
            return [];
        }
        symbols.sort(reverseOrder(compareBy((s) => s.range.endLineNumber - s.range.startLineNumber, numberComparator)));

        return symbols.map((s) => ({ name: s.name, kind: s.kind, startLineNumber: s.range.startLineNumber }));
    }
}

HideUnchangedRegionsFeature.setBreadcrumbsSourceFactory((textModel, instantiationService) => {
    return instantiationService.createInstance(DiffEditorBreadcrumbsSource, textModel);
});
