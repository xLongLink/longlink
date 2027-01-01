/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { RunOnceScheduler } from '@vswork/core/common/async.js';
import { handleAsync, onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { observableValue } from '@vswork/core/common/observable.js';
import { setTimeout0 } from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';
import { LineRange } from '@vswork/editor/common/core/ranges/lineRange.js';
import { OffsetRange } from '@vswork/editor/common/core/ranges/offsetRange.js';
import { LanguageId } from '@vswork/editor/common/encodedTokenAttributes.js';
import { EncodedTokenizationResult } from '@vswork/editor/common/languages.js';
import { IModelChangedEvent, MirrorTextModel } from '@vswork/editor/common/model/mirrorTextModel.js';
import { TokenizerWithStateStore } from '@vswork/editor/common/model/textModelTokens.js';
import {
    AnnotationsUpdate,
    IAnnotationUpdate,
    ISerializedAnnotation
} from '@vswork/editor/common/model/tokens/annotations.js';
import { IFontTokenOption, serializeFontTokenOptions } from '@vswork/editor/common/textModelEvents.js';
import { ContiguousMultilineTokensBuilder } from '@vswork/editor/common/tokens/contiguousMultilineTokensBuilder.js';
import { LineTokens } from '@vswork/editor/common/tokens/lineTokens.js';
import type { diffStateStacksRefEq, StackDiff, StateStack } from 'vscode-textmate';

import { ICreateGrammarResult } from '@/vs/workbench/services/textMate/common/TMGrammarFactory.js';
import { TextMateTokenizationSupport } from '@/vs/workbench/services/textMate/browser/tokenizationSupport/textMateTokenizationSupport.js';
import { TokenizationSupportWithLineLimit } from '@/vs/workbench/services/textMate/browser/tokenizationSupport/tokenizationSupportWithLineLimit.js';
import { StateDeltas } from '@/vs/workbench/services/textMate/browser/backgroundTokenization/worker/textMateTokenizationWorker.worker.js';

export interface TextMateModelTokenizerHost {
    getOrCreateGrammar(languageId: string, encodedLanguageId: LanguageId): Promise<ICreateGrammarResult | null>;
    setTokensAndStates(
        versionId: number,
        tokens: Uint8Array,
        fontTokens: ISerializedAnnotation<IFontTokenOption>[],
        stateDeltas: StateDeltas[]
    ): void;
    reportTokenizationTime(
        timeMs: number,
        languageId: string,
        sourceExtensionId: string | undefined,
        lineLength: number,
        isRandomSample: boolean
    ): void;
    getTextMateLib(): Promise<typeof import('vscode-textmate')>;
}

export class TextMateWorkerTokenizer extends MirrorTextModel {
    private _tokenizerWithStateStore: TokenizerWithStateStore<StateStack> | null = null;
    private _isDisposed: boolean = false;
    private readonly _maxTokenizationLineLength = observableValue(this, -1);
    private _diffStateStacksRefEqFn?: typeof diffStateStacksRefEq;
    private readonly _tokenizeDebouncer = new RunOnceScheduler(() => this._tokenize(), 10);

    constructor(
        uri: URI,
        lines: string[],
        eol: string,
        versionId: number,
        private readonly _host: TextMateModelTokenizerHost,
        private _languageId: string,
        private _encodedLanguageId: LanguageId,
        maxTokenizationLineLength: number
    ) {
        super(uri, lines, eol, versionId);
        this._maxTokenizationLineLength.set(maxTokenizationLineLength, undefined);
        this._resetTokenization()?.catch(onUnexpectedError);
    }

    public override dispose(): void {
        this._isDisposed = true;
        this._tokenizeDebouncer.dispose();
        super.dispose();
    }

    public onLanguageId(languageId: string, encodedLanguageId: LanguageId): void {
        this._languageId = languageId;
        this._encodedLanguageId = encodedLanguageId;
        this._resetTokenization()?.catch(onUnexpectedError);
    }

    override onEvents(e: IModelChangedEvent): void {
        super.onEvents(e);

        this._tokenizerWithStateStore?.store.acceptChanges(e.changes);
        this._tokenizeDebouncer.schedule();
    }

    public acceptMaxTokenizationLineLength(maxTokenizationLineLength: number): void {
        this._maxTokenizationLineLength.set(maxTokenizationLineLength, undefined);
    }

    public retokenize(startLineNumber: number, endLineNumberExclusive: number) {
        if (this._tokenizerWithStateStore) {
            this._tokenizerWithStateStore.store.invalidateEndStateRange(
                new LineRange(startLineNumber, endLineNumberExclusive)
            );
            this._tokenizeDebouncer.schedule();
        }
    }

    private async _resetTokenization() {
        this._tokenizerWithStateStore = null;

        const languageId = this._languageId;
        const encodedLanguageId = this._encodedLanguageId;

        const r = await this._host.getOrCreateGrammar(languageId, encodedLanguageId);

        if (
            this._isDisposed ||
            languageId !== this._languageId ||
            encodedLanguageId !== this._encodedLanguageId ||
            !r
        ) {
            return;
        }

        if (r.grammar) {
            const tokenizationSupport = new TokenizationSupportWithLineLimit(
                this._encodedLanguageId,
                new TextMateTokenizationSupport(
                    r.grammar,
                    r.initialState,
                    false,
                    undefined,
                    () => false,
                    (timeMs, lineLength, isRandomSample) => {
                        this._host.reportTokenizationTime(
                            timeMs,
                            languageId,
                            r.sourceExtensionId,
                            lineLength,
                            isRandomSample
                        );
                    },
                    false
                ),
                Disposable.None,
                this._maxTokenizationLineLength
            );
            this._tokenizerWithStateStore = new TokenizerWithStateStore(this._lines.length, tokenizationSupport);
        } else {
            this._tokenizerWithStateStore = null;
        }
        this._tokenize()?.catch(onUnexpectedError);
    }

    private async _tokenize(): Promise<void> {
        if (this._isDisposed || !this._tokenizerWithStateStore) {
            return;
        }

        if (!this._diffStateStacksRefEqFn) {
            const { diffStateStacksRefEq } = await this._host.getTextMateLib();
            this._diffStateStacksRefEqFn = diffStateStacksRefEq;
        }

        const startTime = new Date().getTime();

        while (true) {
            let tokenizedLines = 0;
            const tokenBuilder = new ContiguousMultilineTokensBuilder();
            const stateDeltaBuilder = new StateDeltaBuilder();
            const fontTokensUpdate: IAnnotationUpdate<IFontTokenOption>[] = [];

            while (true) {
                const lineToTokenize = this._tokenizerWithStateStore.getFirstInvalidLine();
                if (lineToTokenize === null || tokenizedLines > 200) {
                    break;
                }

                tokenizedLines++;

                const text = this._lines[lineToTokenize.lineNumber - 1];
                const r = this._tokenizerWithStateStore.tokenizationSupport.tokenizeEncoded(
                    text,
                    true,
                    lineToTokenize.startState
                );
                if (
                    this._tokenizerWithStateStore.store.setEndState(lineToTokenize.lineNumber, r.endState as StateStack)
                ) {
                    const delta = this._diffStateStacksRefEqFn(lineToTokenize.startState, r.endState as StateStack);
                    stateDeltaBuilder.setState(lineToTokenize.lineNumber, delta);
                } else {
                    stateDeltaBuilder.setState(lineToTokenize.lineNumber, null);
                }

                LineTokens.convertToEndOffset(r.tokens, text.length);
                tokenBuilder.add(lineToTokenize.lineNumber, r.tokens);
                fontTokensUpdate.push(...this._getFontTokensUpdate(lineToTokenize.lineNumber, r));

                const deltaMs = new Date().getTime() - startTime;
                if (deltaMs > 20) {
                    // yield to check for changes
                    break;
                }
            }

            if (tokenizedLines === 0) {
                break;
            }

            const fontUpdate = AnnotationsUpdate.create<IFontTokenOption>(fontTokensUpdate);
            const serializedFontUpdate = fontUpdate.serialize<IFontTokenOption>(serializeFontTokenOptions());
            const stateDeltas = stateDeltaBuilder.getStateDeltas();
            this._host.setTokensAndStates(this._versionId, tokenBuilder.serialize(), serializedFontUpdate, stateDeltas);

            const deltaMs = new Date().getTime() - startTime;
            if (deltaMs > 20) {
                // yield to check for changes
                setTimeout0(handleAsync(() => this._tokenize()));
                return;
            }
        }
    }

    private _getFontTokensUpdate(
        lineNumber: number,
        r: EncodedTokenizationResult
    ): IAnnotationUpdate<IFontTokenOption>[] {
        const fontTokens: IAnnotationUpdate<IFontTokenOption>[] = [];
        const offsetAtLineStart = this._getOffsetAtLineStart(lineNumber);
        const offsetAtNextLineStart = this._getOffsetAtLineStart(lineNumber + 1);
        const offsetAtLineEnd = offsetAtNextLineStart > 0 ? offsetAtNextLineStart - 1 : 0;
        fontTokens.push({ range: new OffsetRange(offsetAtLineStart, offsetAtLineEnd), annotation: undefined });
        if (r.fontInfo.length) {
            for (const fontInfo of r.fontInfo) {
                const offsetAtLineStart = this._getOffsetAtLineStart(lineNumber);
                fontTokens.push({
                    range: new OffsetRange(
                        offsetAtLineStart + fontInfo.startIndex,
                        offsetAtLineStart + fontInfo.endIndex
                    ),
                    annotation: {
                        fontFamily: fontInfo.fontFamily ?? undefined,
                        fontSizeMultiplier: fontInfo.fontSizeMultiplier ?? undefined,
                        lineHeightMultiplier: fontInfo.lineHeightMultiplier ?? undefined
                    }
                });
            }
        }
        return fontTokens;
    }

    private _getOffsetAtLineStart(lineNumber: number): number {
        this._ensureLineStarts();
        return lineNumber - 1 > 0 ? this._lineStarts!.getPrefixSum(lineNumber - 2) : 0;
    }
}

class StateDeltaBuilder {
    private _lastStartLineNumber: number = -1;
    private _stateDeltas: StateDeltas[] = [];

    public setState(lineNumber: number, stackDiff: StackDiff | null): void {
        if (lineNumber === this._lastStartLineNumber + 1) {
            this._stateDeltas[this._stateDeltas.length - 1].stateDeltas.push(stackDiff);
        } else {
            this._stateDeltas.push({ startLineNumber: lineNumber, stateDeltas: [stackDiff] });
        }
        this._lastStartLineNumber = lineNumber;
    }

    public getStateDeltas(): StateDeltas[] {
        return this._stateDeltas;
    }
}
