/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { importAMDNodeModule, resolveAmdNodeModulePath } from '@vswork/core/amdX.js';
import * as domStylesheets from '@vswork/core/browser/domStylesheets.js';
import { equals as equalArray } from '@vswork/core/common/arrays.js';
import { Color } from '@vswork/core/common/color.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable, DisposableStore, IDisposable } from '@vswork/core/common/lifecycle.js';
import { FileAccess, nodeModulesAsarUnpackedPath, nodeModulesPath } from '@vswork/core/common/network.js';
import { IObservable, observableFromEvent } from '@vswork/core/common/observable.js';
import { isWeb } from '@vswork/core/common/platform.js';
import * as resources from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import * as nls from '@vswork/core/nls.js';
import { StandardTokenType } from '@vswork/editor/common/encodedTokenAttributes.js';
import {
    ITokenizationSupport,
    LazyTokenizationSupport,
    TokenizationRegistry
} from '@vswork/editor/common/languages.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import {
    generateTokensCSSForColorMap,
    generateTokensCSSForFontMap
} from '@vswork/editor/common/languages/supports/tokenization.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IExtensionResourceLoaderService } from '@vswork/platform/extensionResourceLoader/common/extensionResourceLoader.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IProgressService, ProgressLocation } from '@vswork/platform/progress/common/progress.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { IFontTokenOptions } from '@vswork/platform/theme/common/themeService.js';
import type { IGrammar, IOnigLib, IRawTheme } from 'vscode-textmate';

import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { builtinLanguages } from '@/vs/workbench/services/language/common/builtinLanguages.js';
import {
    ITextMateThemingRule,
    IWorkbenchColorTheme,
    IWorkbenchThemeService
} from '@/vs/workbench/services/themes/common/workbenchThemeService.js';
import { missingTMGrammarErrorMessage, TMGrammarFactory } from '@/vs/workbench/services/textMate/common/TMGrammarFactory.js';
import { ITMSyntaxExtensionPoint } from '@/vs/workbench/services/textMate/common/TMGrammars.js';
import { IValidEmbeddedLanguagesMap, IValidGrammarDefinition, IValidTokenTypeMap } from '@/vs/workbench/services/textMate/common/TMScopeRegistry.js';
import { ThreadedBackgroundTokenizerFactory } from '@/vs/workbench/services/textMate/browser/backgroundTokenization/threadedBackgroundTokenizerFactory.js';
import { ITextMateTokenizationService } from '@/vs/workbench/services/textMate/browser/textMateTokenizationFeature.js';
import { createTextMateWasmOnigLib, getTextMateWasm } from '@/vs/workbench/services/textMate/browser/textMateWasm.js';
import { TextMateTokenizationSupport } from '@/vs/workbench/services/textMate/browser/tokenizationSupport/textMateTokenizationSupport.js';
import { TokenizationSupportWithLineLimit } from '@/vs/workbench/services/textMate/browser/tokenizationSupport/tokenizationSupportWithLineLimit.js';

export class TextMateTokenizationFeature extends Disposable implements ITextMateTokenizationService {
    private static reportTokenizationTimeCounter = { sync: 0, async: 0 };
    public _serviceBrand: undefined;

    private readonly _styleElement: HTMLStyleElement;
    private readonly _encounteredLanguages: boolean[];

    private _debugMode: boolean;
    private _debugModePrintFunc: (str: string) => void;

    private readonly _grammarDefinitions: IValidGrammarDefinition[] = [];
    private _grammarFactory: TMGrammarFactory | null;
    private _currentTheme: IRawTheme | null;
    private _currentTokenColorMap: string[] | null;
    private _currentTokenFontMap: IFontTokenOptions[] | null;
    private readonly _threadedBackgroundTokenizerFactory;
    private readonly _useTextMateWasm: boolean;

    constructor(
        @ILanguageService private readonly _languageService: ILanguageService,
        @IWorkbenchThemeService
        private readonly _themeService: IWorkbenchThemeService,
        @IExtensionResourceLoaderService
        private readonly _extensionResourceLoaderService: IExtensionResourceLoaderService,
        @INotificationService
        private readonly _notificationService: INotificationService,
        @ILogService private readonly _logService: ILogService,
        @IConfigurationService
        private readonly _configurationService: IConfigurationService,
        @IProgressService private readonly _progressService: IProgressService,
        @IWorkbenchEnvironmentService
        private readonly _environmentService: IWorkbenchEnvironmentService,
        @IInstantiationService
        private readonly _instantiationService: IInstantiationService,
        @ITelemetryService private readonly _telemetryService: ITelemetryService
    ) {
        super();
        this._encounteredLanguages = [];
        this._debugMode = false;
        this._debugModePrintFunc = () => {};
        this._grammarFactory = null;
        this._currentTheme = null;
        this._currentTokenColorMap = null;
        this._currentTokenFontMap = null;
        this._useTextMateWasm = this._configurationService.getValue<boolean>('editor.textMateWebAssembly') === true;
        this._threadedBackgroundTokenizerFactory = this._instantiationService.createInstance(
            ThreadedBackgroundTokenizerFactory,
            (timeMs, languageId, sourceExtensionId, lineLength, isRandomSample) =>
                this._reportTokenizationTime(timeMs, languageId, sourceExtensionId, lineLength, true, isRandomSample),
            () => this.getAsyncTokenizationEnabled(),
            this._useTextMateWasm
        );
        this._vscodeOniguruma = null;

        this._styleElement = domStylesheets.createStyleSheet();
        this._styleElement.className = 'vscode-tokens-styles';

        this._registerGrammars();
        this._updateTheme(this._themeService.getColorTheme(), true);
        this._register(
            this._themeService.onDidColorThemeChange(() => {
                this._updateTheme(this._themeService.getColorTheme(), false);
            })
        );
    }

    private getAsyncTokenizationEnabled(): boolean {
        return !!this._configurationService.getValue<boolean>('editor.experimental.asyncTokenization');
    }

    private getAsyncTokenizationVerification(): boolean {
        return !!this._configurationService.getValue<boolean>('editor.experimental.asyncTokenizationVerification');
    }

    private _registerGrammars(): void {
        const base = FileAccess.asFileUri('vs/workbench/services/language/media');
        for (const { folder, grammars } of builtinLanguages) {
            for (const grammar of grammars) {
                const definition = this._createGrammarDefinition(URI.joinPath(base, folder), grammar);
                this._grammarDefinitions.push(definition);
                const language = definition.language;
                if (language) {
                    const support = this._register(
                        new LazyTokenizationSupport(() => this._createTokenizationSupport(language))
                    );
                    this._register(TokenizationRegistry.registerFactory(language, support));
                }
            }
        }
        this._threadedBackgroundTokenizerFactory.setGrammarDefinitions(this._grammarDefinitions);
    }

    private _createGrammarDefinition(location: URI, grammar: ITMSyntaxExtensionPoint): IValidGrammarDefinition {
        const grammarLocation = resources.joinPath(location, grammar.path);

        const embeddedLanguages = Object.create(null) as IValidEmbeddedLanguagesMap;
        if (grammar.embeddedLanguages) {
            const scopes = Object.keys(grammar.embeddedLanguages);
            for (let i = 0, len = scopes.length; i < len; i++) {
                const scope = scopes[i];
                const language = grammar.embeddedLanguages[scope];
                if (typeof language !== 'string') {
                    // never hurts to be too careful
                    continue;
                }
                if (this._languageService.isRegisteredLanguageId(language)) {
                    embeddedLanguages[scope] = this._languageService.languageIdCodec.encodeLanguageId(language);
                }
            }
        }

        const tokenTypes = Object.create(null) as IValidTokenTypeMap;
        if (grammar.tokenTypes) {
            const scopes = Object.keys(grammar.tokenTypes);
            for (const scope of scopes) {
                const tokenType = grammar.tokenTypes[scope];
                switch (tokenType) {
                    case 'string':
                        tokenTypes[scope] = StandardTokenType.String;
                        break;
                    case 'other':
                        tokenTypes[scope] = StandardTokenType.Other;
                        break;
                    case 'comment':
                        tokenTypes[scope] = StandardTokenType.Comment;
                        break;
                    case 'regex':
                        tokenTypes[scope] = StandardTokenType.RegEx;
                        break;
                }
            }
        }

        const validLanguageId =
            grammar.language && this._languageService.isRegisteredLanguageId(grammar.language)
                ? grammar.language
                : undefined;

        function asStringArray(array: unknown, defaultValue: string[]): string[] {
            if (!Array.isArray(array)) {
                return defaultValue;
            }
            if (!array.every((e) => typeof e === 'string')) {
                return defaultValue;
            }
            return array;
        }

        return {
            location: grammarLocation,
            language: validLanguageId,
            scopeName: grammar.scopeName,
            embeddedLanguages: embeddedLanguages,
            tokenTypes: tokenTypes,
            injectTo: grammar.injectTo,
            balancedBracketSelectors: asStringArray(grammar.balancedBracketScopes, ['*']),
            unbalancedBracketSelectors: asStringArray(grammar.unbalancedBracketScopes, [])
        };
    }

    public startDebugMode(printFn: (str: string) => void, onStop: () => void): void {
        if (this._debugMode) {
            this._notificationService.error(nls.localize('alreadyDebugging', 'Already Logging.'));
            return;
        }

        this._debugModePrintFunc = printFn;
        this._debugMode = true;

        if (this._debugMode) {
            this._progressService
                .withProgress(
                    { location: ProgressLocation.Notification, buttons: [nls.localize('stop', 'Stop')] },
                    (progress) => {
                        progress.report({
                            message: nls.localize(
                                'progress1',
                                'Preparing to log TM Grammar parsing. Press Stop when finished.'
                            )
                        });

                        return this._getVSCodeOniguruma().then((vscodeOniguruma) => {
                            vscodeOniguruma.setDefaultDebugCall(true);
                            progress.report({
                                message: nls.localize(
                                    'progress2',
                                    'Now logging TM Grammar parsing. Press Stop when finished.'
                                )
                            });
                            return new Promise<void>((_resolve, _reject) => {});
                        });
                    },
                    (_choice) => {
                        this._getVSCodeOniguruma()
                            .then((vscodeOniguruma) => {
                                this._debugModePrintFunc = () => {};
                                this._debugMode = false;
                                vscodeOniguruma.setDefaultDebugCall(false);
                                onStop();
                            })
                            .catch(onUnexpectedError);
                    }
                )
                ?.catch(onUnexpectedError);
        }
    }

    private async _getOrCreateGrammarFactory(): Promise<TMGrammarFactory> {
        if (this._grammarFactory) {
            return this._grammarFactory;
        }

        let vscodeTextmate: typeof import('vscode-textmate');
        let onigLib: Promise<IOnigLib>;
        if (this._useTextMateWasm) {
            this._logService.info('[TextMate] using the WebAssembly build of vscode-textmate');
            vscodeTextmate = await getTextMateWasm(this._environmentService.isBuilt);
            onigLib = createTextMateWasmOnigLib();
        } else {
            const [jsTextmate, vscodeOniguruma] = await Promise.all([
                importAMDNodeModule<typeof import('vscode-textmate')>('vscode-textmate', 'release/main.js'),
                this._getVSCodeOniguruma()
            ]);
            vscodeTextmate = jsTextmate;
            onigLib = Promise.resolve({
                createOnigScanner: (sources: string[]) => vscodeOniguruma.createOnigScanner(sources),
                createOnigString: (str: string) => vscodeOniguruma.createOnigString(str)
            });
        }

        // Avoid duplicate instantiations
        if (this._grammarFactory) {
            return this._grammarFactory;
        }

        this._grammarFactory = new TMGrammarFactory(
            {
                logTrace: (msg: string) => this._logService.trace(msg),
                logError: (msg: string, err: unknown) => this._logService.error(msg, err),
                readFile: (resource: URI) => this._extensionResourceLoaderService.readExtensionResource(resource)
            },
            this._grammarDefinitions,
            vscodeTextmate,
            onigLib
        );

        this._updateTheme(this._themeService.getColorTheme(), true);

        return this._grammarFactory;
    }

    private async _createTokenizationSupport(languageId: string): Promise<(ITokenizationSupport & IDisposable) | null> {
        if (!this._languageService.isRegisteredLanguageId(languageId)) {
            return null;
        }
        try {
            const grammarFactory = await this._getOrCreateGrammarFactory();
            if (!grammarFactory.has(languageId)) {
                return null;
            }
            const encodedLanguageId = this._languageService.languageIdCodec.encodeLanguageId(languageId);
            const r = await grammarFactory.createGrammar(languageId, encodedLanguageId);
            if (!r.grammar) {
                return null;
            }
            const maxTokenizationLineLength = observableConfigValue<number>(
                'editor.maxTokenizationLineLength',
                languageId,
                -1,
                this._configurationService
            );
            const store = new DisposableStore();
            const tokenization = store.add(
                new TextMateTokenizationSupport(
                    r.grammar,
                    r.initialState,
                    r.containsEmbeddedLanguages,
                    (textModel, tokenStore) =>
                        this._threadedBackgroundTokenizerFactory.createBackgroundTokenizer(
                            textModel,
                            tokenStore,
                            maxTokenizationLineLength
                        ),
                    () => this.getAsyncTokenizationVerification(),
                    (timeMs, lineLength, isRandomSample) => {
                        this._reportTokenizationTime(
                            timeMs,
                            languageId,
                            r.sourceExtensionId,
                            lineLength,
                            false,
                            isRandomSample
                        );
                    },
                    true
                )
            );
            store.add(
                tokenization.onDidEncounterLanguage((encodedLanguageId) => {
                    if (!this._encounteredLanguages[encodedLanguageId]) {
                        const languageId = this._languageService.languageIdCodec.decodeLanguageId(encodedLanguageId);
                        this._encounteredLanguages[encodedLanguageId] = true;
                        this._languageService.requestBasicLanguageFeatures(languageId);
                    }
                })
            );

            return new TokenizationSupportWithLineLimit(
                encodedLanguageId,
                tokenization,
                store,
                maxTokenizationLineLength
            );
        } catch (err) {
            if (err instanceof Error && err.message === missingTMGrammarErrorMessage) {
                // Don't log this error message
                return null;
            }
            onUnexpectedError(err);
            return null;
        }
    }

    private _updateTheme(colorTheme: IWorkbenchColorTheme, forceUpdate: boolean): void {
        if (
            !forceUpdate &&
            this._currentTheme &&
            this._currentTokenColorMap &&
            equalsTokenRules(this._currentTheme.settings, colorTheme.tokenColors) &&
            equalArray(this._currentTokenColorMap, colorTheme.tokenColorMap) &&
            this._currentTokenFontMap &&
            equalArray(this._currentTokenFontMap, colorTheme.tokenFontMap)
        ) {
            return;
        }
        this._currentTheme = { name: colorTheme.label, settings: colorTheme.tokenColors };
        this._currentTokenColorMap = colorTheme.tokenColorMap;
        this._currentTokenFontMap = colorTheme.tokenFontMap;

        this._grammarFactory?.setTheme(this._currentTheme, this._currentTokenColorMap);
        const colorMap = toColorMap(this._currentTokenColorMap);
        const colorCssRules = generateTokensCSSForColorMap(colorMap);
        const fontCssRules = generateTokensCSSForFontMap(this._currentTokenFontMap);

        this._styleElement.textContent = colorCssRules + fontCssRules;
        TokenizationRegistry.setColorMap(colorMap);

        if (this._currentTheme && this._currentTokenColorMap) {
            this._threadedBackgroundTokenizerFactory.acceptTheme(this._currentTheme, this._currentTokenColorMap);
        }
    }

    public async createTokenizer(languageId: string): Promise<IGrammar | null> {
        if (!this._languageService.isRegisteredLanguageId(languageId)) {
            return null;
        }
        const grammarFactory = await this._getOrCreateGrammarFactory();
        if (!grammarFactory.has(languageId)) {
            return null;
        }
        const encodedLanguageId = this._languageService.languageIdCodec.encodeLanguageId(languageId);
        const { grammar } = await grammarFactory.createGrammar(languageId, encodedLanguageId);
        return grammar;
    }

    private _vscodeOniguruma: Promise<typeof import('vscode-oniguruma')> | null;
    private _getVSCodeOniguruma(): Promise<typeof import('vscode-oniguruma')> {
        if (!this._vscodeOniguruma) {
            this._vscodeOniguruma = (async () => {
                try {
                    const [vscodeOniguruma, wasm] = await Promise.all([
                        importAMDNodeModule<typeof import('vscode-oniguruma')>('vscode-oniguruma', 'release/main.js'),
                        this._loadVSCodeOnigurumaWASM()
                    ]);
                    await vscodeOniguruma.loadWASM({
                        data: wasm,
                        print: (str: string) => {
                            this._debugModePrintFunc(str);
                        }
                    });
                    return vscodeOniguruma;
                } catch (err) {
                    // Do not cache a rejected promise: loading the WASM can fail with a transient
                    // error (e.g. "Failed to fetch" while the window is being torn down). Caching
                    // the rejection would permanently break tokenization for the rest of the
                    // session and cause the same error to be re-reported for every language.
                    this._vscodeOniguruma = null;
                    throw err;
                }
            })();
        }
        return this._vscodeOniguruma;
    }

    private async _loadVSCodeOnigurumaWASM(): Promise<Response | ArrayBuffer> {
        if (isWeb) {
            const response = await fetch(resolveAmdNodeModulePath('vscode-oniguruma', 'release/onig.wasm'));
            // Using the response directly only works if the server sets the MIME type 'application/wasm'.
            // Otherwise, a TypeError is thrown when using the streaming compiler.
            // We therefore use the non-streaming compiler :(.
            return await response.arrayBuffer();
        } else {
            const response = await fetch(
                this._environmentService.isBuilt
                    ? FileAccess.asBrowserUri(
                          `${nodeModulesAsarUnpackedPath}/vscode-oniguruma/release/onig.wasm`
                      ).toString(true)
                    : FileAccess.asBrowserUri(`${nodeModulesPath}/vscode-oniguruma/release/onig.wasm`).toString(true)
            );
            return response;
        }
    }

    private _reportTokenizationTime(
        timeMs: number,
        languageId: string,
        sourceExtensionId: string | undefined,
        lineLength: number,
        fromWorker: boolean,
        isRandomSample: boolean
    ): void {
        const key = fromWorker ? 'async' : 'sync';

        // 50 events per hour (one event has a low probability)
        if (TextMateTokenizationFeature.reportTokenizationTimeCounter[key] > 50) {
            // Don't flood telemetry with too many events
            return;
        }
        if (TextMateTokenizationFeature.reportTokenizationTimeCounter[key] === 0) {
            setTimeout(
                () => {
                    TextMateTokenizationFeature.reportTokenizationTimeCounter[key] = 0;
                },
                1000 * 60 * 60
            );
        }
        TextMateTokenizationFeature.reportTokenizationTimeCounter[key]++;

        this._telemetryService.publicLog2<
            {
                timeMs: number;
                languageId: string;
                lineLength: number;
                fromWorker: boolean;
                sourceExtensionId: string | undefined;
                isRandomSample: boolean;
                tokenizationSetting: number;
            },
            {
                owner: 'hediet';

                timeMs: {
                    classification: 'SystemMetaData';
                    purpose: 'FeatureInsight';
                    comment: 'To understand how long it took to tokenize a random line';
                };
                languageId: {
                    classification: 'SystemMetaData';
                    purpose: 'FeatureInsight';
                    comment: 'To relate the performance to the language';
                };
                lineLength: {
                    classification: 'SystemMetaData';
                    purpose: 'FeatureInsight';
                    comment: 'To relate the performance to the line length';
                };
                fromWorker: {
                    classification: 'SystemMetaData';
                    purpose: 'FeatureInsight';
                    comment: 'To figure out if this line was tokenized sync or async';
                };
                sourceExtensionId: {
                    classification: 'SystemMetaData';
                    purpose: 'FeatureInsight';
                    comment: 'To figure out which extension contributed the grammar';
                };
                isRandomSample: {
                    classification: 'SystemMetaData';
                    purpose: 'FeatureInsight';
                    comment: 'To figure out if this is a random sample or measured because of some other condition.';
                };
                tokenizationSetting: {
                    classification: 'SystemMetaData';
                    purpose: 'FeatureInsight';
                    comment: 'To understand if the user has async tokenization enabled. 0=sync, 1=async, 2=verification';
                };

                comment: 'This event gives insight about the performance certain grammars.';
            }
        >('editor.tokenizedLine', {
            timeMs,
            languageId,
            lineLength,
            fromWorker,
            sourceExtensionId,
            isRandomSample,
            tokenizationSetting: this.getAsyncTokenizationEnabled()
                ? this.getAsyncTokenizationVerification()
                    ? 2
                    : 1
                : 0
        });
    }
}

function toColorMap(colorMap: string[]): Color[] {
    const result: Color[] = [null!];
    for (let i = 1, len = colorMap.length; i < len; i++) {
        result[i] = Color.fromHex(colorMap[i]);
    }
    return result;
}

function equalsTokenRules(a: ITextMateThemingRule[] | null, b: ITextMateThemingRule[] | null): boolean {
    if (!b || !a || b.length !== a.length) {
        return false;
    }
    for (let i = b.length - 1; i >= 0; i--) {
        const r1 = b[i];
        const r2 = a[i];
        if (r1.scope !== r2.scope) {
            return false;
        }
        const s1 = r1.settings;
        const s2 = r2.settings;
        if (s1 && s2) {
            if (
                s1.fontStyle !== s2.fontStyle ||
                s1.foreground !== s2.foreground ||
                s1.background !== s2.background ||
                s1.lineHeight !== s2.lineHeight ||
                s1.fontSize !== s2.fontSize ||
                s1.fontFamily !== s2.fontFamily
            ) {
                return false;
            }
        } else if (!s1 || !s2) {
            return false;
        }
    }
    return true;
}

function observableConfigValue<T>(
    key: string,
    languageId: string,
    defaultValue: T,
    configurationService: IConfigurationService
): IObservable<T> {
    return observableFromEvent(
        (handleChange) =>
            configurationService.onDidChangeConfiguration((e) => {
                if (e.affectsConfiguration(key, { overrideIdentifier: languageId })) {
                    handleChange(e);
                }
            }),
        () => configurationService.getValue<T>(key, { overrideIdentifier: languageId }) ?? defaultValue
    );
}
