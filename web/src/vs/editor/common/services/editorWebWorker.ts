/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { stringDiff } from '@vswork/core/common/diff/diff.js';
import { BugIndicatingError, onUnexpectedError } from '@vswork/core/common/errors.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';
import { StopWatch } from '@vswork/core/common/stopwatch.js';
import { isHighSurrogate } from '@vswork/core/common/strings.js';
import { URI } from '@vswork/core/common/uri.js';
import { IWebWorkerServerRequestHandler } from '@vswork/core/common/worker/webWorker.js';

import { ISerializedStringEdit, StringEdit } from '@/vs/editor/common/core/edits/stringEdit.js';
import { TextEdit as CoreTextEdit } from '@/vs/editor/common/core/edits/textEdit.js';
import { Position } from '@/vs/editor/common/core/position.js';
import { IRange, Range } from '@/vs/editor/common/core/range.js';
import { StringText } from '@/vs/editor/common/core/text/abstractText.js';
import { ensureDependenciesAreSet } from '@/vs/editor/common/core/text/positionToOffset.js';
import { createDictionary } from '@/vs/editor/common/dictionary.js';
import { IDocumentDiffProviderOptions } from '@/vs/editor/common/diff/documentDiffProvider.js';
import {
    ExternalLinesDiffComputer,
    getPackageDiffComputer,
    IPackageDiffComputer
} from '@/vs/editor/common/diff/externalLinesDiffComputer.js';
import { DiffComputer, IChange } from '@/vs/editor/common/diff/legacyLinesDiffComputer.js';
import { ILinesDiffComputer, ILinesDiffComputerOptions } from '@/vs/editor/common/diff/linesDiffComputer.js';
import { linesDiffComputers } from '@/vs/editor/common/diff/linesDiffComputers.js';
import { ILinesDiffWithFallback, resolveLinesDiffComputerWithFallback } from '@/vs/editor/common/diff/linesDiffWithFallback.js';
import { DetailedLineRangeMapping, lineRangeMappingToChange } from '@/vs/editor/common/diff/rangeMapping.js';
import { IColorInformation, IInplaceReplaceSupportResult, ILink, TextEdit } from '@/vs/editor/common/languages.js';
import { computeDefaultDocumentColors } from '@/vs/editor/common/languages/defaultDocumentColorsComputer.js';
import { computeLinks } from '@/vs/editor/common/languages/linkComputer.js';
import { BasicInplaceReplace } from '@/vs/editor/common/languages/supports/inplaceReplaceSupport.js';
import { EndOfLineSequence, ITextModel } from '@/vs/editor/common/model.js';
import { IMirrorTextModel, IModelChangedEvent } from '@/vs/editor/common/model/mirrorTextModel.js';
import {
    computePackageStringDiff,
    DiffTimingRecorder,
    DiffTimings,
    IDiffAlgorithmOptions,
    IDiffTiming,
    IResolvedPackageDiffComputer,
    IStringDiffChange,
    noPackageDiffComputer
} from '@/vs/editor/common/services/diffTiming.js';
import { createMonacoBaseAPI } from '@/vs/editor/common/services/editorBaseApi.js';
import {
    DiffAlgorithmName,
    IDiffComputationResult,
    ILineChange,
    IStringDiffOptions,
    IStringEditFromDiff,
    IUnicodeHighlightsResult
} from '@/vs/editor/common/services/editorWorker.js';
import { FindSectionHeaderOptions, findSectionHeaders, SectionHeader } from '@/vs/editor/common/services/findSectionHeaders.js';
import { ICommonModel, WorkerTextModelSyncServer } from '@/vs/editor/common/services/textModelSync/textModelSync.impl.js';
import { IRawModelData, IWorkerTextModelSyncChannelServer } from '@/vs/editor/common/services/textModelSync/textModelSync.protocol.js';
import { UnicodeHighlighterOptions, UnicodeTextModelHighlighter } from '@/vs/editor/common/services/unicodeTextModelHighlighter.js';

export interface IMirrorModel extends IMirrorTextModel {
    readonly uri: URI;
    readonly version: number;
    getValue(): string;
}

export interface IWorkerContext<H = NonNullable<unknown>> {
    /**
     * A proxy to the main thread host object.
     */
    host: H;
    /**
     * Get all available mirror models in this worker.
     */
    getMirrorModels(): IMirrorModel[];
}

/**
 * Range of a word inside a model.
 * @internal
 */
export interface IWordRange {
    /**
     * The index where the word starts.
     */
    readonly start: number;
    /**
     * The index where the word ends.
     */
    readonly end: number;
}

/**
 * @internal
 */
export class EditorWorker implements IDisposable, IWorkerTextModelSyncChannelServer, IWebWorkerServerRequestHandler {
    _requestHandlerBrand: void = undefined;

    private readonly _workerTextModelSyncServer = new WorkerTextModelSyncServer();
    private readonly _diffTimings = new DiffTimings();
    private _packageDiffComputer: Promise<IPackageDiffComputer | undefined> | undefined;
    private _loadedPackageDiffComputer: IPackageDiffComputer | undefined;
    private _packageDiffComputerFailed = false;

    constructor(private readonly _foreignModule: unknown = null) {}

    dispose(): void {}

    public $ping() {
        return Promise.resolve('pong');
    }

    protected _getModel(uri: string): ICommonModel | undefined {
        return this._workerTextModelSyncServer.getModel(uri);
    }

    public getModels(): ICommonModel[] {
        return this._workerTextModelSyncServer.getModels();
    }

    public $acceptNewModel(data: IRawModelData): void {
        this._workerTextModelSyncServer.$acceptNewModel(data);
    }

    public $acceptModelChanged(uri: string, e: IModelChangedEvent): void {
        this._workerTextModelSyncServer.$acceptModelChanged(uri, e);
    }

    public $acceptRemovedModel(uri: string): void {
        this._workerTextModelSyncServer.$acceptRemovedModel(uri);
    }

    public $computeUnicodeHighlights(
        url: string,
        options: UnicodeHighlighterOptions,
        range?: IRange
    ): Promise<IUnicodeHighlightsResult> {
        return asPromise(() => {
            const model = this._getModel(url);
            if (!model) {
                return {
                    ranges: [],
                    hasMore: false,
                    ambiguousCharacterCount: 0,
                    invisibleCharacterCount: 0,
                    nonBasicAsciiCharacterCount: 0
                };
            }
            return UnicodeTextModelHighlighter.computeUnicodeHighlights(model, options, range);
        });
    }

    public $findSectionHeaders(url: string, options: FindSectionHeaderOptions): Promise<SectionHeader[]> {
        return asPromise(() => {
            const model = this._getModel(url);
            if (!model) {
                return [];
            }
            return findSectionHeaders(model, options);
        });
    }

    // ---- BEGIN diff --------------------------------------------------------------------------

    public async $computeDiff(
        originalUrl: string,
        modifiedUrl: string,
        options: IDocumentDiffProviderOptions,
        algorithm: DiffAlgorithmName,
        verify: boolean = false
    ): Promise<IDiffComputationResult | null> {
        const original = this._getModel(originalUrl);
        const modified = this._getModel(modifiedUrl);
        if (!original || !modified) {
            return null;
        }

        const computeDiff = await resolveLinesDiffComputerWithFallback(algorithm, (a) =>
            this._resolveLinesDiffComputer(a)
        );
        // Read the models only after the await, so the diff and the identity check below see the same model state.
        const computed = computeDiff(original.getLinesContent(), modified.getLinesContent(), options, verify);
        return EditorWorker.toDiffComputationResult(original, modified, computed);
    }

    /** Overridden in tests. */
    protected _resolveLinesDiffComputer(
        algorithm: DiffAlgorithmName
    ): ILinesDiffComputer | Promise<ILinesDiffComputer> {
        return resolveLinesDiffComputer(algorithm);
    }

    private static toDiffComputationResult(
        originalTextModel: ICommonModel | ITextModel,
        modifiedTextModel: ICommonModel | ITextModel,
        computed: ILinesDiffWithFallback
    ): IDiffComputationResult {
        const { result, validity, fallback } = computed;

        const identical =
            result.changes.length > 0 ? false : this._modelsAreIdentical(originalTextModel, modifiedTextModel);

        function getLineChanges(changes: readonly DetailedLineRangeMapping[]): ILineChange[] {
            return changes.map((m) => [
                m.original.startLineNumber,
                m.original.endLineNumberExclusive,
                m.modified.startLineNumber,
                m.modified.endLineNumberExclusive,
                m.innerChanges?.map((m) => [
                    m.originalRange.startLineNumber,
                    m.originalRange.startColumn,
                    m.originalRange.endLineNumber,
                    m.originalRange.endColumn,
                    m.modifiedRange.startLineNumber,
                    m.modifiedRange.startColumn,
                    m.modifiedRange.endLineNumber,
                    m.modifiedRange.endColumn
                ])
            ]);
        }

        return {
            identical,
            quitEarly: result.hitTimeout,
            validity,
            fallback,
            changes: getLineChanges(result.changes),
            moves: result.moves.map((m) => [
                m.lineRangeMapping.original.startLineNumber,
                m.lineRangeMapping.original.endLineNumberExclusive,
                m.lineRangeMapping.modified.startLineNumber,
                m.lineRangeMapping.modified.endLineNumberExclusive,
                getLineChanges(m.changes)
            ])
        };
    }

    private static _modelsAreIdentical(
        original: ICommonModel | ITextModel,
        modified: ICommonModel | ITextModel
    ): boolean {
        const originalLineCount = original.getLineCount();
        const modifiedLineCount = modified.getLineCount();
        if (originalLineCount !== modifiedLineCount) {
            return false;
        }
        for (let line = 1; line <= originalLineCount; line++) {
            const originalLine = original.getLineContent(line);
            const modifiedLine = modified.getLineContent(line);
            if (originalLine !== modifiedLine) {
                return false;
            }
        }
        return true;
    }

    public async $computeDirtyDiff(
        originalUrl: string,
        modifiedUrl: string,
        ignoreTrimWhitespace: boolean,
        options?: IDiffAlgorithmOptions
    ): Promise<IChange[] | null> {
        const resolved = options?.usePackage ? await this._resolvePackageDiffComputer() : noPackageDiffComputer;
        const original = this._getModel(originalUrl);
        const modified = this._getModel(modifiedUrl);
        if (!original || !modified) {
            return null;
        }

        const timing = options?.measureId !== undefined ? new DiffTimingRecorder() : undefined;
        const originalLines = original.getLinesContent();
        const modifiedLines = modified.getLinesContent();

        let packageFailed = resolved.failed;
        let diff: { changes: IChange[]; hitTimeout: boolean } | undefined;
        if (resolved.computer) {
            try {
                const result = new ExternalLinesDiffComputer(resolved.computer.computer).computeDiff(
                    originalLines,
                    modifiedLines,
                    { ignoreTrimWhitespace, maxComputationTimeMs: 1000, computeMoves: false, extendToSubwords: false }
                );
                diff = { changes: result.changes.map(lineRangeMappingToChange), hitTimeout: result.hitTimeout };
            } catch (e) {
                onUnexpectedError(e);
                packageFailed = true;
            }
        }
        if (!diff) {
            const result = new DiffComputer(originalLines, modifiedLines, {
                shouldComputeCharChanges: false,
                shouldPostProcessCharChanges: false,
                shouldIgnoreTrimWhitespace: ignoreTrimWhitespace,
                shouldMakePrettyDiff: true,
                maxComputationTime: 1000
            }).computeDiff();
            diff = { changes: result.changes, hitTimeout: result.quitEarly };
        }

        if (timing && options?.measureId !== undefined) {
            timing.addLinesDiff(originalLines, modifiedLines, diff.changes);
            this._diffTimings.set(
                options.measureId,
                timing.finish('dirtyDiff', resolved, packageFailed, diff.hitTimeout)
            );
        }
        return diff.changes;
    }

    /**
     * The timing of a call with {@link IDiffAlgorithmOptions.measureId}. Take it right after the call returned.
     */
    public $takeDiffTiming(measureId: number): IDiffTiming | undefined {
        return this._diffTimings.take(measureId);
    }

    private async _resolvePackageDiffComputer(): Promise<IResolvedPackageDiffComputer> {
        const sw = StopWatch.create();
        const computer = await this._loadPackageDiffComputer();
        return { computer, loadMs: sw.elapsed(), failed: this._packageDiffComputerFailed };
    }

    /**
     * Does not wait for the package to load: the main thread gives minimal edits only a second.
     * Until it has loaded, the old algorithm is used.
     */
    private _getLoadedPackageDiffComputer(): IResolvedPackageDiffComputer {
        if (!this._loadedPackageDiffComputer) {
            this._loadPackageDiffComputer()?.catch(onUnexpectedError);
        }
        return { computer: this._loadedPackageDiffComputer, loadMs: 0, failed: this._packageDiffComputerFailed };
    }

    private _loadPackageDiffComputer(): Promise<IPackageDiffComputer | undefined> {
        if (!this._packageDiffComputer) {
            this._packageDiffComputer = this._getPackageDiffComputer().then(
                (computer) => {
                    this._loadedPackageDiffComputer = computer;
                    return computer;
                },
                () => {
                    // The timings report the failure.
                    this._packageDiffComputerFailed = true;
                    return undefined;
                }
            );
        }
        return this._packageDiffComputer;
    }

    /** Overridden in tests. */
    protected _getPackageDiffComputer(): Promise<IPackageDiffComputer> {
        return getPackageDiffComputer();
    }

    public async $computeStringDiff(
        original: string,
        modified: string,
        options: IStringDiffOptions,
        algorithm: DiffAlgorithmName
    ): Promise<{ edit: ISerializedStringEdit; isCoarse: boolean }> {
        const result = await computeStringDiffWithMetadata(original, modified, options, algorithm);
        return { edit: result.edit.toJson(), isCoarse: result.isCoarse };
    }

    // ---- END diff --------------------------------------------------------------------------

    // ---- BEGIN minimal edits ---------------------------------------------------------------

    private static readonly _diffLimit = 100000;

    public $computeMoreMinimalEdits(
        modelUrl: string,
        edits: TextEdit[],
        pretty: boolean,
        options?: IDiffAlgorithmOptions
    ): Promise<TextEdit[]> {
        return asPromise(() => {
            const resolved = options?.usePackage ? this._getLoadedPackageDiffComputer() : noPackageDiffComputer;
            const model = this._getModel(modelUrl);
            if (!model) {
                return edits;
            }

            const timing = options?.measureId !== undefined ? new DiffTimingRecorder() : undefined;
            let packageFailed = resolved.failed;
            let timedOut = false;
            const computeChanges = (original: string, modified: string): readonly IStringDiffChange[] => {
                if (resolved.computer && !packageFailed) {
                    try {
                        const result = computePackageStringDiff(resolved.computer.computer, original, modified, 1000);
                        timedOut ||= result.hitTimeout;
                        return result.changes;
                    } catch (e) {
                        onUnexpectedError(e);
                        packageFailed = true;
                    }
                }
                return stringDiff(original, modified, pretty);
            };

            const result: TextEdit[] = [];
            let lastEol: EndOfLineSequence | undefined = undefined;

            edits = edits.slice(0).sort((a, b) => {
                if (a.range && b.range) {
                    return Range.compareRangesUsingStarts(a.range, b.range);
                }
                // eol only changes should go to the end
                const aRng = a.range ? 0 : 1;
                const bRng = b.range ? 0 : 1;
                return aRng - bRng;
            });

            // merge adjacent edits
            let writeIndex = 0;
            for (let readIndex = 1; readIndex < edits.length; readIndex++) {
                if (
                    Range.getEndPosition(edits[writeIndex].range).equals(Range.getStartPosition(edits[readIndex].range))
                ) {
                    edits[writeIndex].range = Range.fromPositions(
                        Range.getStartPosition(edits[writeIndex].range),
                        Range.getEndPosition(edits[readIndex].range)
                    );
                    edits[writeIndex].text += edits[readIndex].text;
                } else {
                    writeIndex++;
                    edits[writeIndex] = edits[readIndex];
                }
            }
            edits.length = writeIndex + 1;

            for (const { range, text: initialText, eol } of edits) {
                let text = initialText;
                if (typeof eol === 'number') {
                    lastEol = eol;
                }

                if (Range.isEmpty(range) && !text) {
                    // empty change
                    continue;
                }

                const original = model.getValueInRange(range);
                text = text.replace(/\r\n|\n|\r/g, model.eol);

                if (original === text) {
                    // noop
                    continue;
                }

                // make sure diff won't take too long
                if (Math.max(text.length, original.length) > EditorWorker._diffLimit) {
                    result.push({ range, text });
                    continue;
                }

                // compute diff between original and edit.text
                const changes = computeChanges(original, text);
                timing?.addStringDiff(original, text, changes);
                const editOffset = model.offsetAt(Range.lift(range).getStartPosition());
                const newEdits: TextEdit[] = [];
                let useOriginalEdit = false;

                for (const change of changes) {
                    const originalEnd = change.originalStart + change.originalLength;
                    const start = model.positionAt(editOffset + change.originalStart);
                    const end = model.positionAt(editOffset + originalEnd);
                    const startLineContent = model.getLineContent(start.lineNumber);
                    const endLineContent = model.getLineContent(end.lineNumber);
                    const startFollowsHighSurrogate =
                        start.column > 1 && isHighSurrogate(startLineContent.charCodeAt(start.column - 2));
                    const endFollowsHighSurrogate =
                        end.column > 1 &&
                        end.column <= endLineContent.length &&
                        isHighSurrogate(endLineContent.charCodeAt(end.column - 2));
                    if (startFollowsHighSurrogate || endFollowsHighSurrogate) {
                        useOriginalEdit = true;
                        break;
                    }

                    const newEdit: TextEdit = {
                        text: text.slice(change.modifiedStart, change.modifiedStart + change.modifiedLength),
                        range: {
                            startLineNumber: start.lineNumber,
                            startColumn: start.column,
                            endLineNumber: end.lineNumber,
                            endColumn: end.column
                        }
                    };

                    if (model.getValueInRange(newEdit.range) !== newEdit.text) {
                        newEdits.push(newEdit);
                    }
                }

                if (useOriginalEdit) {
                    result.push({ range, text });
                } else {
                    result.push(...newEdits);
                }
            }

            if (typeof lastEol === 'number') {
                result.push({
                    eol: lastEol,
                    text: '',
                    range: { startLineNumber: 0, startColumn: 0, endLineNumber: 0, endColumn: 0 }
                });
            }

            if (timing && options?.measureId !== undefined) {
                this._diffTimings.set(
                    options.measureId,
                    timing.finish('minimalEdits', resolved, packageFailed, timedOut)
                );
            }

            return result;
        });
    }

    public $computeHumanReadableDiff(
        modelUrl: string,
        edits: TextEdit[],
        options: ILinesDiffComputerOptions
    ): TextEdit[] {
        const model = this._getModel(modelUrl);
        if (!model) {
            return edits;
        }

        const result: TextEdit[] = [];
        let lastEol: EndOfLineSequence | undefined = undefined;

        edits = edits.slice(0).sort((a, b) => {
            if (a.range && b.range) {
                return Range.compareRangesUsingStarts(a.range, b.range);
            }
            // eol only changes should go to the end
            const aRng = a.range ? 0 : 1;
            const bRng = b.range ? 0 : 1;
            return aRng - bRng;
        });

        for (const { range, text: initialText, eol } of edits) {
            let text = initialText;
            if (typeof eol === 'number') {
                lastEol = eol;
            }

            if (Range.isEmpty(range) && !text) {
                // empty change
                continue;
            }

            const original = model.getValueInRange(range);
            text = text.replace(/\r\n|\n|\r/g, model.eol);

            if (original === text) {
                // noop
                continue;
            }

            // make sure diff won't take too long
            if (Math.max(text.length, original.length) > EditorWorker._diffLimit) {
                result.push({ range, text });
                continue;
            }

            // compute diff between original and edit.text

            const originalLines = original.split(/\r\n|\n|\r/);
            const modifiedLines = text.split(/\r\n|\n|\r/);

            const diff = linesDiffComputers.getDefault().computeDiff(originalLines, modifiedLines, options);

            const start = Range.lift(range).getStartPosition();

            function addPositions(pos1: Position, pos2: Position): Position {
                return new Position(
                    pos1.lineNumber + pos2.lineNumber - 1,
                    pos2.lineNumber === 1 ? pos1.column + pos2.column - 1 : pos2.column
                );
            }

            function getText(lines: string[], range: Range): string[] {
                const result: string[] = [];
                for (let i = range.startLineNumber; i <= range.endLineNumber; i++) {
                    const line = lines[i - 1];
                    if (i === range.startLineNumber && i === range.endLineNumber) {
                        result.push(line.substring(range.startColumn - 1, range.endColumn - 1));
                    } else if (i === range.startLineNumber) {
                        result.push(line.substring(range.startColumn - 1));
                    } else if (i === range.endLineNumber) {
                        result.push(line.substring(0, range.endColumn - 1));
                    } else {
                        result.push(line);
                    }
                }
                return result;
            }

            for (const c of diff.changes) {
                if (c.innerChanges) {
                    for (const x of c.innerChanges) {
                        result.push({
                            range: Range.fromPositions(
                                addPositions(start, x.originalRange.getStartPosition()),
                                addPositions(start, x.originalRange.getEndPosition())
                            ),
                            text: getText(modifiedLines, x.modifiedRange).join(model.eol)
                        });
                    }
                } else {
                    throw new BugIndicatingError('The experimental diff algorithm always produces inner changes');
                }
            }
        }

        if (typeof lastEol === 'number') {
            result.push({
                eol: lastEol,
                text: '',
                range: { startLineNumber: 0, startColumn: 0, endLineNumber: 0, endColumn: 0 }
            });
        }

        return result;
    }

    // ---- END minimal edits ---------------------------------------------------------------

    public $computeLinks(modelUrl: string): Promise<ILink[] | null> {
        return asPromise(() => {
            const model = this._getModel(modelUrl);
            if (!model) {
                return null;
            }

            return computeLinks(model);
        });
    }

    // --- BEGIN default document colors -----------------------------------------------------------

    public $computeDefaultDocumentColors(modelUrl: string): Promise<IColorInformation[] | null> {
        return asPromise(() => {
            const model = this._getModel(modelUrl);
            if (!model) {
                return null;
            }
            return computeDefaultDocumentColors(model);
        });
    }

    // ---- BEGIN suggest --------------------------------------------------------------------------

    private static readonly _suggestionsLimit = 10000;

    public $textualSuggest(
        modelUrls: string[],
        leadingWord: string | undefined,
        wordDef: string,
        wordDefFlags: string
    ): Promise<{ words: string[]; duration: number } | null> {
        return asPromise(() => {
            const sw = new StopWatch();
            const wordDefRegExp = new RegExp(wordDef, wordDefFlags);
            const seen = new Set<string>();

            outer: for (const url of modelUrls) {
                const model = this._getModel(url);
                if (!model) {
                    continue;
                }

                for (const word of model.words(wordDefRegExp)) {
                    if (word === leadingWord || !isNaN(Number(word))) {
                        continue;
                    }
                    seen.add(word);
                    if (seen.size > EditorWorker._suggestionsLimit) {
                        break outer;
                    }
                }
            }

            return { words: Array.from(seen), duration: sw.elapsed() };
        });
    }

    // ---- END suggest --------------------------------------------------------------------------

    //#region -- word ranges --

    public $computeWordRanges(
        modelUrl: string,
        range: IRange,
        wordDef: string,
        wordDefFlags: string
    ): Promise<{ [word: string]: IRange[] }> {
        return asPromise(() => {
            const result = createDictionary<IRange[]>();
            const model = this._getModel(modelUrl);
            if (!model) {
                return result;
            }
            const wordDefRegExp = new RegExp(wordDef, wordDefFlags);
            for (let line = range.startLineNumber; line < range.endLineNumber; line++) {
                const words = model.getLineWords(line, wordDefRegExp);
                for (const word of words) {
                    if (!isNaN(Number(word.word))) {
                        continue;
                    }
                    let array = result[word.word];
                    if (!array) {
                        array = [];
                        result[word.word] = array;
                    }
                    array.push({
                        startLineNumber: line,
                        startColumn: word.startColumn,
                        endLineNumber: line,
                        endColumn: word.endColumn
                    });
                }
            }
            return result;
        });
    }

    //#endregion

    public $navigateValueSet(
        modelUrl: string,
        range: IRange,
        up: boolean,
        wordDef: string,
        wordDefFlags: string
    ): Promise<IInplaceReplaceSupportResult | null> {
        return asPromise(() => {
            const model = this._getModel(modelUrl);
            if (!model) {
                return null;
            }

            const wordDefRegExp = new RegExp(wordDef, wordDefFlags);

            if (range.startColumn === range.endColumn) {
                range = {
                    startLineNumber: range.startLineNumber,
                    startColumn: range.startColumn,
                    endLineNumber: range.endLineNumber,
                    endColumn: range.endColumn + 1
                };
            }

            const selectionText = model.getValueInRange(range);

            const wordRange = model.getWordAtPosition(
                { lineNumber: range.startLineNumber, column: range.startColumn },
                wordDefRegExp
            );
            if (!wordRange) {
                return null;
            }
            const word = model.getValueInRange(wordRange);
            const result = BasicInplaceReplace.INSTANCE.navigateValueSet(range, selectionText, wordRange, word, up);
            return result;
        });
    }

    // ---- BEGIN foreign module support --------------------------------------------------------------------------

    // foreign method request
    public $fmr(method: string, args: unknown[]): Promise<unknown> {
        return asPromise(() => {
            const target = this._foreignModule;
            const handler: unknown =
                target && (typeof target === 'object' || typeof target === 'function')
                    ? Reflect.get(target, method)
                    : undefined;
            if (typeof handler !== 'function') {
                throw new Error('Missing requestHandler or method: ' + method);
            }
            const result: unknown = Reflect.apply(handler, target, args);
            return result;
        });
    }

    // ---- END foreign module support --------------------------------------------------------------------------
}

// This is only available in a Web Worker
declare function importScripts(...urls: string[]): void;

if (typeof importScripts === 'function') {
    // Running in a web worker
    globalThis.monaco = createMonacoBaseAPI();
}

function resolveLinesDiffComputer(algorithm: DiffAlgorithmName): ILinesDiffComputer | Promise<ILinesDiffComputer> {
    switch (algorithm) {
        case 'legacy':
            return linesDiffComputers.getLegacy();
        case 'advanced':
            return linesDiffComputers.getDefault();
        case 'advanced-external':
            return linesDiffComputers.getAdvancedExternal();
        case 'advanced-wasm':
            return linesDiffComputers.getAdvancedWasm();
    }
}

/**
 * @internal
 */
export async function computeStringDiff(
    original: string,
    modified: string,
    options: IStringDiffOptions,
    algorithm: DiffAlgorithmName
): Promise<StringEdit> {
    return (await computeStringDiffWithMetadata(original, modified, options, algorithm)).edit;
}

/** @internal */
export async function computeStringDiffWithMetadata(
    original: string,
    modified: string,
    options: IStringDiffOptions,
    algorithm: DiffAlgorithmName
): Promise<IStringEditFromDiff> {
    ensureDependenciesAreSet();

    const originalText = new StringText(original);
    const originalLines = originalText.getLines();
    const modifiedText = new StringText(modified);
    const modifiedLines = modifiedText.getLines();

    const diffOptions: ILinesDiffComputerOptions = {
        ignoreTrimWhitespace: false,
        maxComputationTimeMs: options.maxComputationTimeMs,
        computeMoves: false,
        extendToSubwords: false
    };
    if (options.computeRawChanges) {
        if (algorithm !== 'advanced') {
            throw new BugIndicatingError('Raw character changes require the built-in advanced diff algorithm.');
        }
        const result = linesDiffComputers
            .getDefault()
            .computeDiffWithRawChanges(originalLines, modifiedLines, diffOptions);
        const edit = originalText
            .getTransformer()
            .getStringEdit(new CoreTextEdit(result.rawChanges.map((change) => change.toTextEdit(modifiedText))));
        return { edit, isCoarse: result.diff.hitTimeout };
    }

    const diffAlgorithm = await resolveLinesDiffComputer(algorithm);
    const result = diffAlgorithm.computeDiff(originalLines, modifiedLines, diffOptions);

    const textEdit = DetailedLineRangeMapping.toTextEdit(result.changes, modifiedText);
    const strEdit = originalText.getTransformer().getStringEdit(textEdit);

    return { edit: strEdit, isCoarse: result.hitTimeout };
}
