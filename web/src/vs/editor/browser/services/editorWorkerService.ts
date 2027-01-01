/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { WindowIntervalTimer } from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { isNonEmptyArray } from '@vswork/core/common/arrays.js';
import { RunOnceScheduler, timeout } from '@vswork/core/common/async.js';
import { canceled, onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable, IDisposable } from '@vswork/core/common/lifecycle.js';
import { FileAccess } from '@vswork/core/common/network.js';
import { StopWatch } from '@vswork/core/common/stopwatch.js';
import { URI } from '@vswork/core/common/uri.js';
import { IWebWorkerClient, logOnceWebWorkerWarning, Proxied } from '@vswork/core/common/worker/webWorker.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { WebWorkerDescriptor } from '@vswork/platform/webWorker/browser/webWorkerDescriptor.js';
import { IWebWorkerService } from '@vswork/platform/webWorker/browser/webWorkerService.js';

import { StringEdit } from '@/vs/editor/common/core/edits/stringEdit.js';
import { Position } from '@/vs/editor/common/core/position.js';
import { IRange, Range } from '@/vs/editor/common/core/range.js';
import { LineRange } from '@/vs/editor/common/core/ranges/lineRange.js';
import { OffsetRange } from '@/vs/editor/common/core/ranges/offsetRange.js';
import { StringText } from '@/vs/editor/common/core/text/abstractText.js';
import { IDocumentDiff, IDocumentDiffProviderOptions } from '@/vs/editor/common/diff/documentDiffProvider.js';
import { IChange } from '@/vs/editor/common/diff/legacyLinesDiffComputer.js';
import { ILinesDiffComputerOptions, MovedText } from '@/vs/editor/common/diff/linesDiffComputer.js';
import { DetailedLineRangeMapping, LineRangeMapping, lineRangeMappingFromRangeMappings, lineRangeMappingToChange, RangeMapping } from '@/vs/editor/common/diff/rangeMapping.js';
import * as languages from '@/vs/editor/common/languages.js';
import { ILanguageConfigurationService } from '@/vs/editor/common/languages/languageConfigurationRegistry.js';
import { EndOfLinePreference, ITextModel } from '@/vs/editor/common/model.js';
import { isCompletionsEnabledWithTextResourceConfig } from '@/vs/editor/common/services/completionsEnablement.js';
import { IDiffAlgorithmOptions } from '@/vs/editor/common/services/diffTiming.js';
import { EditorWorker } from '@/vs/editor/common/services/editorWebWorker.js';
import {
    DiffAlgorithmName,
    IEditorWorkerService,
    ILineChange,
    IStringDiffOptions,
    IStringEditFromDiff,
    IUnicodeHighlightsResult
} from '@/vs/editor/common/services/editorWorker.js';
import { EditorWorkerHost } from '@/vs/editor/common/services/editorWorkerHost.js';
import { FindSectionHeaderOptions, SectionHeader } from '@/vs/editor/common/services/findSectionHeaders.js';
import { ILanguageFeaturesService } from '@/vs/editor/common/services/languageFeatures.js';
import { IModelService } from '@/vs/editor/common/services/model.js';
import { WorkerTextModelSyncClient } from '@/vs/editor/common/services/textModelSync/textModelSync.impl.js';
import { ITextResourceConfigurationService } from '@/vs/editor/common/services/textResourceConfiguration.js';
import { UnicodeHighlighterOptions } from '@/vs/editor/common/services/unicodeTextModelHighlighter.js';
import { DiffAlgorithmRollout } from '@/vs/editor/browser/services/diffAlgorithmRollout.js';

/**
 * Stop the worker if it was not needed for 5 min.
 */
const STOP_WORKER_DELTA_TIME_MS = 5 * 60 * 1000;

function canSyncModel(modelService: IModelService, resource: URI): boolean {
    const model = modelService.getModel(resource);
    if (!model) {
        return false;
    }
    if (model.isTooLargeForSyncing()) {
        return false;
    }
    return true;
}

function workspaceResource(uri: URI) {
    return uri.scheme === 'vswork' || uri.scheme === 'vswork-git';
}

export class EditorWorkerService extends Disposable implements IEditorWorkerService {
    declare readonly _serviceBrand: undefined;
    workspaceDiff?: IEditorWorkerService['workspaceDiff'];

    public static readonly workerDescriptor = new WebWorkerDescriptor({
        esmModuleLocation: () => FileAccess.asBrowserUri('vs/editor/common/services/editorWebWorkerMain.js'),
        esmModuleLocationBundler: () => new URL('../../common/services/editorWebWorkerMain.ts?esm', import.meta.url),
        label: 'editorWorkerService'
    });

    private readonly _modelService: IModelService;
    private readonly _workerManager: WorkerManager;
    private readonly _logService: ILogService;
    private readonly _diffAlgorithmRollout: DiffAlgorithmRollout;

    constructor(
        @IModelService modelService: IModelService,
        @ITextResourceConfigurationService
        configurationService: ITextResourceConfigurationService,
        @ILogService logService: ILogService,
        @ILanguageConfigurationService
        private readonly _languageConfigurationService: ILanguageConfigurationService,
        @ILanguageFeaturesService languageFeaturesService: ILanguageFeaturesService,
        @IWebWorkerService private readonly _webWorkerService: IWebWorkerService,
        @ITelemetryService telemetryService: ITelemetryService
    ) {
        super();
        this._modelService = modelService;
        this._diffAlgorithmRollout = new DiffAlgorithmRollout(configurationService, telemetryService);

        this._workerManager = this._register(
            new WorkerManager(EditorWorkerService.workerDescriptor, this._modelService, this._webWorkerService)
        );
        this._logService = logService;

        // register default link-provider and default completions-provider
        this._register(
            languageFeaturesService.linkProvider.register(
                { language: '*', hasAccessToAllModels: true },
                {
                    provideLinks: async (model, _token) => {
                        if (!canSyncModel(this._modelService, model.uri)) {
                            return Promise.resolve({ links: [] }); // File too large
                        }
                        const worker = await this._workerWithResources([model.uri]);
                        const links = await worker.$computeLinks(model.uri.toString());
                        return links && { links };
                    }
                }
            )
        );
        this._register(
            languageFeaturesService.completionProvider.register(
                '*',
                new WordBasedCompletionItemProvider(
                    this._workerManager,
                    configurationService,
                    this._modelService,
                    this._languageConfigurationService,
                    this._logService,
                    languageFeaturesService
                )
            )
        );
    }

    public canComputeUnicodeHighlights(uri: URI): boolean {
        return canSyncModel(this._modelService, uri);
    }

    public async computedUnicodeHighlights(
        uri: URI,
        options: UnicodeHighlighterOptions,
        range?: IRange
    ): Promise<IUnicodeHighlightsResult> {
        const worker = await this._workerWithResources([uri]);
        return worker.$computeUnicodeHighlights(uri.toString(), options, range);
    }

    public async computeDiff(
        original: URI,
        modified: URI,
        options: IDocumentDiffProviderOptions,
        algorithm: DiffAlgorithmName,
        verify?: boolean
    ): Promise<IDocumentDiff | null> {
        const left = this._modelService.getModel(original);
        const right = this._modelService.getModel(modified);
        if (workspaceResource(original) && workspaceResource(modified)) {
            if (!this.workspaceDiff || !left || !right || left.isTooLargeForSyncing() || right.isTooLargeForSyncing()) return null;
            const a = new StringText(left.getValue(EndOfLinePreference.LF));
            const b = new StringText(right.getValue(EndOfLinePreference.LF));
            const version = [left.getVersionId(), right.getVersionId()];
            const result = await this.workspaceDiff({
                original: a.value, modified: b.value, computeMoves: options.computeMoves,
                ignoreTrimWhitespace: options.ignoreTrimWhitespace, extendToSubwords: options.extendToSubwords,
                maxComputationTimeMs: options.maxComputationTimeMs
            });
            if (left.isDisposed() || right.isDisposed() || left.getVersionId() !== version[0] || right.getVersionId() !== version[1]) return null;
            if (!result) return null;
            const mapping = ([x, y, u, v]: [number, number, number, number]) => {
                if (x > y || u > v || y > a.value.length || v > b.value.length) throw new Error('Invalid diff range.');
                return new RangeMapping(a.getTransformer().getRange(new OffsetRange(x, y)), b.getTransformer().getRange(new OffsetRange(u, v)));
            };
            const lines = (range: Range) => new LineRange(range.startLineNumber, range.endLineNumber + (range.endColumn === 1 ? 0 : 1));
            return {
                identical: a.value === b.value,
                quitEarly: result.quitEarly,
                changes: lineRangeMappingFromRangeMappings(result.changes.map(mapping), a, b),
                moves: result.moves.map(move => {
                    const span = mapping(move.range);
                    return new MovedText(new LineRangeMapping(lines(span.originalRange), lines(span.modifiedRange)),
                        lineRangeMappingFromRangeMappings(move.changes.map(mapping), a, b, true));
                })
            };
        }
        return this.computeWorkerDiff(original, modified, options, algorithm, verify);
    }

    private async computeWorkerDiff(original: URI, modified: URI, options: IDocumentDiffProviderOptions, algorithm: DiffAlgorithmName, verify?: boolean) {
        const worker = await this._workerWithResources([original, modified], /* forceLargeModels */ true);
        const result = await worker.$computeDiff(original.toString(), modified.toString(), options, algorithm, verify);
        if (!result) {
            return null;
        }
        // Convert from space efficient JSON data to rich objects.
        const diff: IDocumentDiff = {
            identical: result.identical,
            quitEarly: result.quitEarly,
            validity: result.validity,
            fallback: result.fallback,
            changes: toLineRangeMappings(result.changes),
            moves: result.moves.map(
                (m) =>
                    new MovedText(
                        new LineRangeMapping(new LineRange(m[0], m[1]), new LineRange(m[2], m[3])),
                        toLineRangeMappings(m[4])
                    )
            )
        };
        return diff;

        function toLineRangeMappings(changes: readonly ILineChange[]): readonly DetailedLineRangeMapping[] {
            return changes.map(
                (c) =>
                    new DetailedLineRangeMapping(
                        new LineRange(c[0], c[1]),
                        new LineRange(c[2], c[3]),
                        c[4]?.map(
                            (c) =>
                                new RangeMapping(new Range(c[0], c[1], c[2], c[3]), new Range(c[4], c[5], c[6], c[7]))
                        )
                    )
            );
        }
    }

    public canComputeDirtyDiff(original: URI, modified: URI): boolean {
        return canSyncModel(this._modelService, original) && canSyncModel(this._modelService, modified);
    }

    public async computeDirtyDiff(
        original: URI,
        modified: URI,
        ignoreTrimWhitespace: boolean
    ): Promise<IChange[] | null> {
        if (workspaceResource(original) && workspaceResource(modified)) {
            const diff = await this.computeDiff(original, modified, {
                ignoreTrimWhitespace, computeMoves: false, maxComputationTimeMs: 1000
            }, 'advanced');
            return diff ? diff.changes.map(lineRangeMappingToChange) : null;
        }
        const options = this._diffAlgorithmRollout.start('dirtyDiff', modified);
        const sw = StopWatch.create();
        const worker = await this._workerWithResources([original, modified]);
        const result = await worker.$computeDirtyDiff(
            original.toString(),
            modified.toString(),
            ignoreTrimWhitespace,
            options
        );
        this._reportDiffTiming(worker, options, sw.elapsed())?.catch(onUnexpectedError);
        return result;
    }

    private async _reportDiffTiming(
        worker: Proxied<EditorWorker>,
        options: IDiffAlgorithmOptions,
        totalMs: number
    ): Promise<void> {
        if (options.measureId === undefined) {
            return;
        }
        try {
            this._diffAlgorithmRollout.report(await worker.$takeDiffTiming(options.measureId), totalMs);
        } catch {
            // e.g. the worker was stopped
        }
    }

    private async workspaceEdits(resource: URI, edits: languages.TextEdit[]) {
        const model = this._modelService.getModel(resource);
        if (!model || !this.workspaceDiff) throw canceled();
        const [edit] = edits;
        if (edits.length !== 1 || !edit.range || edit.eol !== undefined || model.isTooLargeForSyncing()) return edits;
        const version = model.getVersionId();
        const start = model.getOffsetAt(Range.getStartPosition(edit.range));
        const original = model.getValueInRange(edit.range);
        const modified = edit.text.replace(/\r\n|\r|\n/g, model.getEOL());
        const result = await this.workspaceDiff({
            original, modified, computeMoves: false, ignoreTrimWhitespace: false, maxComputationTimeMs: 1000
        });
        if (model.isDisposed() || model.getVersionId() !== version || !result) throw canceled();
        if (result.quitEarly) return edits;
        return result.changes.map(([x, y, u, v]) => {
            if (x > y || u > v || y > original.length || v > modified.length) throw new Error('Invalid edit range.');
            return {
                range: Range.fromPositions(model.getPositionAt(start + x), model.getPositionAt(start + y)),
                text: modified.slice(u, v)
            };
        });
    }

    public async computeMoreMinimalEdits(
        resource: URI,
        edits: languages.TextEdit[] | null | undefined,
        pretty: boolean = false
    ): Promise<languages.TextEdit[] | undefined> {
        if (isNonEmptyArray(edits)) {
            if (workspaceResource(resource)) return this.workspaceEdits(resource, edits);
            if (!canSyncModel(this._modelService, resource)) {
                return Promise.resolve(edits); // File too large
            }
            const options = this._diffAlgorithmRollout.start('minimalEdits', resource);
            const sw = StopWatch.create();
            const result = this._workerWithResources([resource]).then(async (worker) => {
                const minimalEdits = await worker.$computeMoreMinimalEdits(resource.toString(), edits, pretty, options);
                this._reportDiffTiming(worker, options, sw.elapsed())?.catch(onUnexpectedError);
                return minimalEdits;
            });
            result
                .finally(() =>
                    this._logService.trace('FORMAT#computeMoreMinimalEdits', resource.toString(true), sw.elapsed())
                )
                .catch(onUnexpectedError);
            return Promise.race([result, timeout(1000).then(() => edits)]);
        } else {
            return Promise.resolve(undefined);
        }
    }

    public computeHumanReadableDiff(
        resource: URI,
        edits: languages.TextEdit[] | null | undefined
    ): Promise<languages.TextEdit[] | undefined> {
        if (isNonEmptyArray(edits)) {
            if (workspaceResource(resource)) return this.workspaceEdits(resource, edits);
            if (!canSyncModel(this._modelService, resource)) {
                return Promise.resolve(edits); // File too large
            }
            const sw = StopWatch.create();
            const opts: ILinesDiffComputerOptions = {
                ignoreTrimWhitespace: false,
                maxComputationTimeMs: 1000,
                computeMoves: false
            };
            const result = this._workerWithResources([resource])
                .then((worker) => worker.$computeHumanReadableDiff(resource.toString(), edits, opts))
                .catch((err) => {
                    onUnexpectedError(err);
                    // In case of an exception, fall back to computeMoreMinimalEdits
                    return this.computeMoreMinimalEdits(resource, edits, true);
                });
            result
                .finally(() =>
                    this._logService.trace('FORMAT#computeHumanReadableDiff', resource.toString(true), sw.elapsed())
                )
                .catch(onUnexpectedError);
            return result;
        } else {
            return Promise.resolve(undefined);
        }
    }

    public async computeStringEditFromDiff(
        original: string,
        modified: string,
        options: IStringDiffOptions,
        algorithm: DiffAlgorithmName
    ): Promise<StringEdit> {
        return (await this.computeStringEditFromDiffWithMetadata(original, modified, options, algorithm)).edit;
    }

    public async computeStringEditFromDiffWithMetadata(
        original: string,
        modified: string,
        options: IStringDiffOptions,
        algorithm: DiffAlgorithmName
    ): Promise<IStringEditFromDiff> {
        try {
            const worker = await this._workerWithResources([]);
            const result = await worker.$computeStringDiff(original, modified, options, algorithm);
            return { edit: StringEdit.fromJson(result.edit), isCoarse: result.isCoarse };
        } catch (e) {
            onUnexpectedError(e);
            return { edit: StringEdit.replace(OffsetRange.ofLength(original.length), modified), isCoarse: true };
        }
    }

    public canNavigateValueSet(resource: URI): boolean {
        return canSyncModel(this._modelService, resource);
    }

    public async navigateValueSet(
        resource: URI,
        range: IRange,
        up: boolean
    ): Promise<languages.IInplaceReplaceSupportResult | null> {
        const model = this._modelService.getModel(resource);
        if (!model) {
            return null;
        }
        const wordDefRegExp = this._languageConfigurationService
            .getLanguageConfiguration(model.getLanguageId())
            .getWordDefinition();
        const wordDef = wordDefRegExp.source;
        const wordDefFlags = wordDefRegExp.flags;
        const worker = await this._workerWithResources([resource]);
        return worker.$navigateValueSet(resource.toString(), range, up, wordDef, wordDefFlags);
    }

    public canComputeWordRanges(resource: URI): boolean {
        return canSyncModel(this._modelService, resource);
    }

    public async computeWordRanges(resource: URI, range: IRange): Promise<{ [word: string]: IRange[] } | null> {
        const model = this._modelService.getModel(resource);
        if (!model) {
            return Promise.resolve(null);
        }
        const wordDefRegExp = this._languageConfigurationService
            .getLanguageConfiguration(model.getLanguageId())
            .getWordDefinition();
        const wordDef = wordDefRegExp.source;
        const wordDefFlags = wordDefRegExp.flags;
        const worker = await this._workerWithResources([resource]);
        return worker.$computeWordRanges(resource.toString(), range, wordDef, wordDefFlags);
    }

    public async findSectionHeaders(uri: URI, options: FindSectionHeaderOptions): Promise<SectionHeader[]> {
        const worker = await this._workerWithResources([uri]);
        return worker.$findSectionHeaders(uri.toString(), options);
    }

    public async computeDefaultDocumentColors(uri: URI): Promise<languages.IColorInformation[] | null> {
        const worker = await this._workerWithResources([uri]);
        return worker.$computeDefaultDocumentColors(uri.toString());
    }

    private async _workerWithResources(
        resources: URI[],
        forceLargeModels: boolean = false
    ): Promise<Proxied<EditorWorker>> {
        const worker = await this._workerManager.withWorker();
        return await worker.workerWithSyncedResources(resources, forceLargeModels);
    }
}

class WordBasedCompletionItemProvider implements languages.CompletionItemProvider {
    private readonly _workerManager: WorkerManager;
    private readonly _configurationService: ITextResourceConfigurationService;
    private readonly _modelService: IModelService;

    readonly _debugDisplayName = 'wordbasedCompletions';

    constructor(
        workerManager: WorkerManager,
        configurationService: ITextResourceConfigurationService,
        modelService: IModelService,
        private readonly languageConfigurationService: ILanguageConfigurationService,
        private readonly logService: ILogService,
        private readonly languageFeaturesService: ILanguageFeaturesService
    ) {
        this._workerManager = workerManager;
        this._configurationService = configurationService;
        this._modelService = modelService;
    }

    async provideCompletionItems(model: ITextModel, position: Position): Promise<languages.CompletionList | undefined> {
        type WordBasedSuggestionsConfig = {
            wordBasedSuggestions?:
                'off' | 'currentDocument' | 'matchingDocuments' | 'allDocuments' | 'offWithInlineSuggestions';
        };
        const config = this._configurationService.getValue<WordBasedSuggestionsConfig>(model.uri, position, 'editor');
        if (config.wordBasedSuggestions === 'off') {
            return undefined;
        }

        if (
            config.wordBasedSuggestions === 'offWithInlineSuggestions' &&
            this.languageFeaturesService.inlineCompletionsProvider.has(model) &&
            isCompletionsEnabledWithTextResourceConfig(this._configurationService, model.uri, model.getLanguageId())
        ) {
            return undefined;
        }

        const models: URI[] = [];
        if (config.wordBasedSuggestions === 'currentDocument') {
            // only current file and only if not too large
            if (canSyncModel(this._modelService, model.uri)) {
                models.push(model.uri);
            }
        } else {
            // either all files or files of same language
            for (const candidate of this._modelService.getModels()) {
                if (!canSyncModel(this._modelService, candidate.uri)) {
                    continue;
                }
                if (candidate === model) {
                    models.unshift(candidate.uri);
                } else if (
                    config.wordBasedSuggestions === 'allDocuments' ||
                    candidate.getLanguageId() === model.getLanguageId()
                ) {
                    models.push(candidate.uri);
                }
            }
        }

        if (models.length === 0) {
            return undefined; // File too large, no other files
        }

        const wordDefRegExp = this.languageConfigurationService
            .getLanguageConfiguration(model.getLanguageId())
            .getWordDefinition();
        const word = model.getWordAtPosition(position);
        const replace = !word
            ? Range.fromPositions(position)
            : new Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn);
        const insert = replace.setEndPosition(position.lineNumber, position.column);

        // Trace logging about the word and replace/insert ranges
        this.logService.trace(
            '[WordBasedCompletionItemProvider]',
            `word: "${word?.word || ''}", wordDef: "${wordDefRegExp}", replace: [${replace.toString()}], insert: [${insert.toString()}]`
        );

        const client = await this._workerManager.withWorker();
        const data = await client.textualSuggest(models, word?.word, wordDefRegExp);
        if (!data) {
            return undefined;
        }

        return {
            duration: data.duration,
            suggestions: data.words.map((word): languages.CompletionItem => {
                return {
                    kind: languages.CompletionItemKind.Text,
                    label: word,
                    insertText: word,
                    range: { insert, replace }
                };
            })
        };
    }
}

class WorkerManager extends Disposable {
    private readonly _modelService: IModelService;
    private readonly _webWorkerService: IWebWorkerService;
    private _editorWorkerClient: EditorWorkerClient | null;
    private _lastWorkerUsedTime: number;

    constructor(
        private readonly _workerDescriptor: WebWorkerDescriptor,
        @IModelService modelService: IModelService,
        @IWebWorkerService webWorkerService: IWebWorkerService
    ) {
        super();
        this._modelService = modelService;
        this._webWorkerService = webWorkerService;
        this._editorWorkerClient = null;
        this._lastWorkerUsedTime = new Date().getTime();

        const stopWorkerInterval = this._register(new WindowIntervalTimer());
        stopWorkerInterval.cancelAndSet(
            () => this._checkStopIdleWorker(),
            Math.round(STOP_WORKER_DELTA_TIME_MS / 2),
            mainWindow
        );

        // check once per burst of removals, `getModels` is O(n) and many models can be disposed at once
        const checkStopEmptyWorker = this._register(new RunOnceScheduler(() => this._checkStopEmptyWorker(), 0));
        this._register(
            this._modelService.onModelRemoved((_) => {
                if (this._editorWorkerClient && !checkStopEmptyWorker.isScheduled()) {
                    checkStopEmptyWorker.schedule();
                }
            })
        );
    }

    public override dispose(): void {
        if (this._editorWorkerClient) {
            this._editorWorkerClient.dispose();
            this._editorWorkerClient = null;
        }
        super.dispose();
    }

    /**
     * Check if the model service has no more models and stop the worker if that is the case.
     */
    private _checkStopEmptyWorker(): void {
        if (!this._editorWorkerClient) {
            return;
        }

        const models = this._modelService.getModels();
        if (models.length === 0) {
            // There are no more models => nothing possible for me to do
            this._editorWorkerClient.dispose();
            this._editorWorkerClient = null;
        }
    }

    /**
     * Check if the worker has been idle for a while and then stop it.
     */
    private _checkStopIdleWorker(): void {
        if (!this._editorWorkerClient) {
            return;
        }

        const timeSinceLastWorkerUsedTime = new Date().getTime() - this._lastWorkerUsedTime;
        if (timeSinceLastWorkerUsedTime > STOP_WORKER_DELTA_TIME_MS) {
            this._editorWorkerClient.dispose();
            this._editorWorkerClient = null;
        }
    }

    public withWorker(): Promise<EditorWorkerClient> {
        this._lastWorkerUsedTime = new Date().getTime();
        if (!this._editorWorkerClient) {
            this._editorWorkerClient = new EditorWorkerClient(
                this._workerDescriptor,
                false,
                this._modelService,
                this._webWorkerService
            );
        }
        return Promise.resolve(this._editorWorkerClient);
    }
}

class SynchronousWorkerClient<T extends IDisposable> implements IWebWorkerClient<T> {
    private readonly _instance: T;
    public readonly proxy: Proxied<T>;

    constructor(instance: T) {
        this._instance = instance;
        this.proxy = this._instance as Proxied<T>;
    }

    public dispose(): void {
        this._instance.dispose();
    }

    public setChannel<T extends object>(_channel: string, _handler: T): void {
        throw new Error(`Not supported`);
    }

    public getChannel<T extends object>(_channel: string): Proxied<T> {
        throw new Error(`Not supported`);
    }
}

export interface IEditorWorkerClient {
    fhr(method: string, args: unknown[]): Promise<unknown>;
}

export class EditorWorkerClient extends Disposable implements IEditorWorkerClient {
    private readonly _modelService: IModelService;
    private readonly _webWorkerService: IWebWorkerService;
    private readonly _keepIdleModels: boolean;
    private _worker: IWebWorkerClient<EditorWorker> | null;
    private _modelManager: WorkerTextModelSyncClient | null;
    private _disposed = false;

    constructor(
        private readonly _workerDescriptorOrWorker: WebWorkerDescriptor | Worker | Promise<Worker>,
        keepIdleModels: boolean,
        @IModelService modelService: IModelService,
        @IWebWorkerService webWorkerService: IWebWorkerService
    ) {
        super();
        this._modelService = modelService;
        this._webWorkerService = webWorkerService;
        this._keepIdleModels = keepIdleModels;
        this._worker = null;
        this._modelManager = null;
    }

    // foreign host request
    public fhr(_method: string, _args: unknown[]): Promise<unknown> {
        throw new Error(`Not implemented!`);
    }

    private _getOrCreateWorker(): IWebWorkerClient<EditorWorker> {
        if (!this._worker) {
            try {
                this._worker = this._register(
                    this._webWorkerService.createWorkerClient<EditorWorker>(this._workerDescriptorOrWorker)
                );
                EditorWorkerHost.setChannel(this._worker, this._createEditorWorkerHost());
            } catch (err) {
                logOnceWebWorkerWarning(err);
                this._worker = this._createFallbackLocalWorker();
            }
        }
        return this._worker;
    }

    protected async _getProxy(): Promise<Proxied<EditorWorker>> {
        try {
            const proxy = this._getOrCreateWorker().proxy;
            await proxy.$ping();
            return proxy;
        } catch (err) {
            logOnceWebWorkerWarning(err);
            this._worker = this._createFallbackLocalWorker();
            return this._worker.proxy;
        }
    }

    private _createFallbackLocalWorker(): SynchronousWorkerClient<EditorWorker> {
        return new SynchronousWorkerClient(new EditorWorker(null));
    }

    private _createEditorWorkerHost(): EditorWorkerHost {
        return { $fhr: (method, args) => this.fhr(method, args) };
    }

    private _getOrCreateModelManager(proxy: Proxied<EditorWorker>): WorkerTextModelSyncClient {
        if (!this._modelManager) {
            this._modelManager = this._register(
                new WorkerTextModelSyncClient(proxy, this._modelService, this._keepIdleModels)
            );
        }
        return this._modelManager;
    }

    public async workerWithSyncedResources(
        resources: URI[],
        forceLargeModels: boolean = false
    ): Promise<Proxied<EditorWorker>> {
        if (this._disposed) {
            return Promise.reject(canceled());
        }
        const proxy = await this._getProxy();
        this._getOrCreateModelManager(proxy).ensureSyncedResources(resources, forceLargeModels);
        return proxy;
    }

    public async textualSuggest(
        resources: URI[],
        leadingWord: string | undefined,
        wordDefRegExp: RegExp
    ): Promise<{ words: string[]; duration: number } | null> {
        const proxy = await this.workerWithSyncedResources(resources);
        const wordDef = wordDefRegExp.source;
        const wordDefFlags = wordDefRegExp.flags;
        return proxy.$textualSuggest(
            resources.map((r) => r.toString()),
            leadingWord,
            wordDef,
            wordDefFlags
        );
    }

    override dispose(): void {
        super.dispose();
        this._disposed = true;
    }
}
