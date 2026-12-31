/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise, timeout } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { BugIndicatingError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable, DisposableStore, IReference } from '@vswork/core/common/lifecycle.js';
import { autorun, derived } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { buildHistoryFromTasks, renderSwimlanes } from '@vswork/core/tests/common/executionGraph.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { runWithFakedTimers } from '@vswork/core/tests/common/timeTravelScheduler.js';
import { createTraceLogger, ITraceLogEntry, ITraceLogger } from '@vswork/core/tests/common/virtualScheduling/index.js';
import { IAccessibilitySignalService } from '@vswork/platform/accessibilitySignal/browser/accessibilitySignalService.js';
import {
    IDefaultAccountService,
    MANAGED_SETTINGS_FRESHNESS_NOT_REQUIRED
} from '@vswork/platform/defaultAccount/common/defaultAccount.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { CoreEditingCommands, CoreNavigationCommands } from '../../../../../../src/vs/editor/browser/coreCommands.js';
import { IBulkEditService } from '../../../../../../src/vs/editor/browser/services/bulkEditService.js';
import {
    IRenameSymbolTrackerService,
    NullRenameSymbolTrackerService
} from '../../../../../../src/vs/editor/browser/services/renameSymbolTrackerService.js';
import { TextEdit } from '../../../../../../src/vs/editor/common/core/edits/textEdit.js';
import { Position } from '../../../../../../src/vs/editor/common/core/position.js';
import { Range } from '../../../../../../src/vs/editor/common/core/range.js';
import { PositionOffsetTransformer } from '../../../../../../src/vs/editor/common/core/text/positionToOffset.js';
import {
    IInlineCompletionChangeHint,
    InlineCompletion,
    InlineCompletionContext,
    InlineCompletions,
    InlineCompletionsProvider
} from '../../../../../../src/vs/editor/common/languages.js';
import { ITextModel } from '../../../../../../src/vs/editor/common/model.js';
import { ILanguageFeaturesService } from '../../../../../../src/vs/editor/common/services/languageFeatures.js';
import { LanguageFeaturesService } from '../../../../../../src/vs/editor/common/services/languageFeaturesService.js';
import { IModelService } from '../../../../../../src/vs/editor/common/services/model.js';
import { IResolvedTextEditorModel, ITextModelService } from '../../../../../../src/vs/editor/common/services/resolverService.js';
import { ViewModel } from '../../../../../../src/vs/editor/common/viewModel/viewModelImpl.js';
import { InlineCompletionsController } from '../../../../../../src/vs/editor/contrib/inlineCompletions/browser/controller/inlineCompletionsController.js';
import { InlineCompletionsModel } from '../../../../../../src/vs/editor/contrib/inlineCompletions/browser/model/inlineCompletionsModel.js';
import { InlineSuggestionsView } from '../../../../../../src/vs/editor/contrib/inlineCompletions/browser/view/inlineSuggestionsView.js';
import {
    ITestCodeEditor,
    TestCodeEditorInstantiationOptions,
    withAsyncTestCodeEditor
} from '../../../browser/testCodeEditor.js';

export class MockInlineCompletionsProvider implements InlineCompletionsProvider {
    private returnValue: InlineCompletion[] = [];
    private delayMs: number = 0;

    private callHistory = new Array<unknown>();
    private calledTwiceIn50Ms = false;

    private readonly _onDidChangeEmitter = new Emitter<IInlineCompletionChangeHint | void>();
    public readonly onDidChangeInlineCompletions: Event<IInlineCompletionChangeHint | void> =
        this._onDidChangeEmitter.event;

    constructor(public readonly enableForwardStability = false) {}

    public setReturnValue(value: InlineCompletion | undefined, delayMs: number = 0): void {
        this.returnValue = value ? [value] : [];
        this.delayMs = delayMs;
    }

    public setReturnValues(values: InlineCompletion[], delayMs: number = 0): void {
        this.returnValue = values;
        this.delayMs = delayMs;
    }

    public getAndClearCallHistory() {
        const history = [...this.callHistory];
        this.callHistory = [];
        return history;
    }

    public assertNotCalledTwiceWithin50ms() {
        if (this.calledTwiceIn50Ms) {
            throw new Error(
                'provideInlineCompletions has been called at least twice within 50ms. This should not happen.'
            );
        }
    }

    /**
     * Fire an onDidChange event with an optional change hint.
     */
    public fireOnDidChange(changeHint?: IInlineCompletionChangeHint): void {
        this._onDidChangeEmitter.fire(changeHint);
    }

    private lastTimeMs: number | undefined = undefined;

    async provideInlineCompletions(
        model: ITextModel,
        position: Position,
        context: InlineCompletionContext,
        _token: CancellationToken
    ): Promise<InlineCompletions> {
        const currentTimeMs = new Date().getTime();
        if (this.lastTimeMs && currentTimeMs - this.lastTimeMs < 50) {
            this.calledTwiceIn50Ms = true;
        }
        this.lastTimeMs = currentTimeMs;

        this.callHistory.push({
            position: position.toString(),
            triggerKind: context.triggerKind,
            text: model.getValue(),
            ...(context.changeHint !== undefined ? { changeHint: context.changeHint } : {})
        });
        const result = new Array<InlineCompletion>();
        for (const v of this.returnValue) {
            const x = { ...v };
            if (!x.range) {
                x.range = model.getFullModelRange();
            }
            result.push(x);
        }

        if (this.delayMs > 0) {
            await timeout(this.delayMs);
        }

        return { items: result, enableForwardStability: this.enableForwardStability };
    }
    disposeInlineCompletions() {}
    handleItemDidShow() {}
}

export class MockSearchReplaceCompletionsProvider implements InlineCompletionsProvider {
    private _map = new Map<string, string>();

    public add(search: string, replace: string): void {
        this._map.set(search, replace);
    }

    provideInlineCompletions(
        model: ITextModel,
        _position: Position,
        _context: InlineCompletionContext,
        _token: CancellationToken
    ): Promise<InlineCompletions> {
        return asPromise(() => {
            const text = model.getValue();
            for (const [search, replace] of this._map) {
                const idx = text.indexOf(search);
                // replace idx...idx+text.length with replace
                if (idx !== -1) {
                    const range = Range.fromPositions(
                        model.getPositionAt(idx),
                        model.getPositionAt(idx + search.length)
                    );
                    return { items: [{ range, insertText: replace, isInlineEdit: true }] };
                }
            }
            return { items: [] };
        });
    }
    disposeInlineCompletions() {}
    handleItemDidShow() {}
}

export class InlineEditContext extends Disposable {
    public readonly prettyViewStates = new Array<string | undefined>();

    constructor(
        model: InlineCompletionsModel,
        private readonly editor: ITestCodeEditor,
        private readonly _logger?: ITraceLogger
    ) {
        super();

        const edit = derived((reader) => {
            const state = model.state.read(reader);
            return state ? new TextEdit(state.edits) : undefined;
        });

        this._register(
            autorun((reader) => {
                /** @description update */
                const e = edit.read(reader);
                let view: string | undefined;

                if (e) {
                    view = e.toString(this.editor.getValue());
                } else {
                    view = undefined;
                }

                this.prettyViewStates.push(view);
            })
        );
    }

    public getAndClearViewStates(): (string | undefined)[] {
        const arr = [...this.prettyViewStates];
        this.prettyViewStates.length = 0;
        this._logger?.log(`getAndClearViewStates() => ${JSON.stringify(arr)}`);
        return arr;
    }
}

export class GhostTextContext extends Disposable {
    public readonly prettyViewStates = new Array<string | undefined>();
    private _currentPrettyViewState: string | undefined;
    public get currentPrettyViewState() {
        return this._currentPrettyViewState;
    }

    constructor(
        model: InlineCompletionsModel,
        private readonly editor: ITestCodeEditor,
        private readonly _logger?: ITraceLogger
    ) {
        super();

        this._register(
            autorun((reader) => {
                /** @description update */
                const ghostText = model.primaryGhostText.read(reader);
                let view: string | undefined;
                if (ghostText) {
                    view = ghostText.render(this.editor.getValue(), true);
                } else {
                    view = this.editor.getValue();
                }

                if (this._currentPrettyViewState !== view) {
                    this.prettyViewStates.push(view);
                }
                this._currentPrettyViewState = view;
            })
        );
    }

    public getAndClearViewStates(): (string | undefined)[] {
        const arr = [...this.prettyViewStates];
        this.prettyViewStates.length = 0;
        this._logger?.log(`getAndClearViewStates() => ${JSON.stringify(arr)}`);
        return arr;
    }

    public keyboardType(text: string): void {
        this._logger?.log(`keyboardType(${JSON.stringify(text)})`);
        this.editor.trigger('keyboard', 'type', { text });
    }

    public cursorUp(): void {
        this.editor.runCommandSync(CoreNavigationCommands.CursorUp, null);
    }

    public cursorRight(): void {
        this.editor.runCommandSync(CoreNavigationCommands.CursorRight, null);
    }

    public cursorLeft(): void {
        this.editor.runCommandSync(CoreNavigationCommands.CursorLeft, null);
    }

    public cursorDown(): void {
        this.editor.runCommandSync(CoreNavigationCommands.CursorDown, null);
    }

    public cursorLineEnd(): void {
        this.editor.runCommandSync(CoreNavigationCommands.CursorLineEnd, null);
    }

    public leftDelete(): void {
        this.editor.runCommandSync(CoreEditingCommands.DeleteLeft, null);
    }
}

export interface IWithAsyncTestCodeEditorAndInlineCompletionsModel {
    editor: ITestCodeEditor;
    editorViewModel: ViewModel;
    model: InlineCompletionsModel;
    context: GhostTextContext;
    store: DisposableStore;
    logger: ITraceLogger;
    instantiationService: TestInstantiationService;
}

export async function withAsyncTestCodeEditorAndInlineCompletionsModel<T>(
    text: string,
    options: TestCodeEditorInstantiationOptions & {
        provider?: InlineCompletionsProvider;
        fakeClock?: boolean;
        logTimeTrace?: boolean;
    },
    callback: (args: IWithAsyncTestCodeEditorAndInlineCompletionsModel) => Promise<T>
): Promise<T> {
    const logs: ITraceLogEntry[] = [];
    const logger = createTraceLogger(logs);
    return await runWithFakedTimers(
        {
            useFakeTimers: options.fakeClock,
            onHistory: options.logTimeTrace
                ? (history) => {
                      const mode = options.fakeClock ? 'virtual time' : 'real time';
                      const out: string =
                          history.length === 0 && logs.length === 0
                              ? `[time trace ${mode}] (no events)`
                              : `[time trace ${mode}] ${history.length} events, ${logs.length} log lines\n${renderSwimlanes(buildHistoryFromTasks(history, history[0]?.time ?? 0, logs))}`;
                      // Prefix is allowlisted in the test renderer's diagnostic-output filter.
                      console.log(out);
                  }
                : undefined
        },
        async () => {
            const disposableStore = new DisposableStore();

            try {
                if (options.provider) {
                    const languageFeaturesService = new LanguageFeaturesService();
                    if (!options.serviceCollection) {
                        options.serviceCollection = new ServiceCollection();
                    }
                    options.serviceCollection.set(ILanguageFeaturesService, languageFeaturesService);
                    options.serviceCollection.set(
                        IAccessibilitySignalService,
                        new (class extends mock<IAccessibilitySignalService>() {
                            override playSignal = () => Promise.resolve();
                            override isSoundEnabled = () => false;
                        })()
                    );
                    options.serviceCollection.set(IBulkEditService, {
                        apply: () => {
                            return Promise.reject(new Error('IBulkEditService.apply not implemented'));
                        },
                        hasPreviewHandler: () => {
                            throw new Error('IBulkEditService.hasPreviewHandler not implemented');
                        },
                        setPreviewHandler: () => {
                            throw new Error('IBulkEditService.setPreviewHandler not implemented');
                        },
                        _serviceBrand: undefined
                    });
                    options.serviceCollection.set(ITextModelService, new SyncDescriptor(MockTextModelService));
                    options.serviceCollection.set(IDefaultAccountService, {
                        _serviceBrand: undefined,
                        onDidChangeDefaultAccount: Event.None,
                        onDidChangePolicyData: Event.None,
                        policyData: null,
                        currentDefaultAccount: null,
                        copilotTokenInfo: null,
                        onDidChangeCopilotTokenInfo: Event.None,
                        managedSettingsFetchStatus: null,
                        managedSettingsFetchedAt: null,
                        managedSettingsRawResponse: null,
                        managedSettingsCompatibilityError: null,
                        onDidChangeManagedSettingsCompatibilityError: Event.None,
                        managedSettingsFreshness: MANAGED_SETTINGS_FRESHNESS_NOT_REQUIRED,
                        onDidChangeManagedSettingsFreshness: Event.None,
                        getDefaultAccount: () => Promise.resolve(null),
                        setDefaultAccountProvider: () => {},
                        getDefaultAccountAuthenticationProvider: () => {
                            return { id: 'mockProvider', name: 'Mock Provider', enterprise: false };
                        },
                        resolveGitHubUrl: (path: string) => `https://github.com/${path}`,
                        refresh: () => {
                            return Promise.resolve(null);
                        },
                        signIn: () => {
                            return Promise.resolve(null);
                        },
                        signOut: async () => {}
                    });
                    options.serviceCollection.set(IRenameSymbolTrackerService, new NullRenameSymbolTrackerService());

                    const d = languageFeaturesService.inlineCompletionsProvider.register(
                        { pattern: '**' },
                        options.provider
                    );
                    disposableStore.add(d);
                }

                let result: T;
                await withAsyncTestCodeEditor(text, options, async (editor, editorViewModel, instantiationService) => {
                    instantiationService.stubInstance(InlineSuggestionsView, {
                        shouldShowHoverAtViewZone: () => false,
                        dispose: () => {}
                    });
                    const controller = instantiationService.createInstance(InlineCompletionsController, editor);
                    const model = controller.model.get()!;
                    const context = new GhostTextContext(model, editor, logger);
                    try {
                        result = await callback({
                            editor,
                            editorViewModel,
                            model,
                            context,
                            store: disposableStore,
                            logger,
                            instantiationService
                        });
                    } finally {
                        context.dispose();
                        model.dispose();
                        controller.dispose();
                    }
                });

                if (options.provider instanceof MockInlineCompletionsProvider) {
                    options.provider.assertNotCalledTwiceWithin50ms();
                }

                return result!;
            } finally {
                disposableStore.dispose();
            }
        }
    );
}

export class AnnotatedString {
    public readonly value: string;
    public readonly markers: { mark: string; idx: number }[];

    constructor(src: string, annotations: string[] = ['↓']) {
        const markers = findMarkers(src, annotations);
        this.value = markers.textWithoutMarkers;
        this.markers = markers.results;
    }

    getMarkerOffset(markerIdx = 0): number {
        if (markerIdx >= this.markers.length) {
            throw new BugIndicatingError(`Marker index ${markerIdx} out of bounds`);
        }
        return this.markers[markerIdx].idx;
    }
}

function findMarkers(
    text: string,
    markers: string[]
): { results: { mark: string; idx: number }[]; textWithoutMarkers: string } {
    const results: { mark: string; idx: number }[] = [];
    let textWithoutMarkers = '';

    markers.sort((a, b) => b.length - a.length);

    let pos = 0;
    for (let i = 0; i < text.length;) {
        let foundMarker = false;
        for (const marker of markers) {
            if (text.startsWith(marker, i)) {
                results.push({ mark: marker, idx: pos });
                i += marker.length;
                foundMarker = true;
                break;
            }
        }
        if (!foundMarker) {
            textWithoutMarkers += text[i];
            pos++;
            i++;
        }
    }

    return { results, textWithoutMarkers };
}

export class AnnotatedText extends AnnotatedString {
    private readonly _transformer = new PositionOffsetTransformer(this.value);

    getMarkerPosition(markerIdx = 0): Position {
        return this._transformer.getPosition(this.getMarkerOffset(markerIdx));
    }
}

class MockTextModelService implements ITextModelService {
    readonly _serviceBrand: undefined;

    constructor(@IModelService private readonly _modelService: IModelService) {}

    createModelReference(resource: URI): Promise<IReference<IResolvedTextEditorModel>> {
        return asPromise(() => {
            const model = this._modelService.getModel(resource);
            if (!model) {
                throw new Error(`MockTextModelService: Model not found for ${resource.toString()}`);
            }
            return {
                object: {
                    textEditorModel: model,
                    getLanguageId: () => model.getLanguageId(),
                    isReadonly: () => false,
                    isDisposed: () => model.isDisposed(),
                    isResolved: () => true,
                    onWillDispose: model.onWillDispose,
                    resolve: async () => {},
                    createSnapshot: () => model.createSnapshot(),
                    dispose: () => {}
                },
                dispose: () => {}
            };
        });
    }

    registerTextModelContentProvider(): never {
        throw new Error('MockTextModelService.registerTextModelContentProvider not implemented');
    }

    createSyntheticDocument(): never {
        throw new Error('MockTextModelService.createSyntheticDocument not implemented');
    }

    canHandleResource(): boolean {
        return false;
    }
}
