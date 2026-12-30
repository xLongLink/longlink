/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    CodeActionKind,
    getCSSLanguageService,
    getLESSLanguageService,
    getSCSSLanguageService,
    LanguageService,
    LanguageSettings,
    Position,
    Stylesheet,
    TextDocument
} from 'vscode-css-languageservice';
import {
    InsertTextFormat,
    ConfigurationRequest,
    Connection,
    Diagnostic,
    Disposable,
    FormattingOptions,
    InitializeParams,
    InitializeResult,
    NotificationType,
    Range,
    ServerCapabilities,
    TextDocumentIdentifier,
    TextDocuments,
    TextDocumentSyncKind,
    TextEdit,
    WorkspaceFolder
} from 'vscode-languageserver';
import { URI } from 'vscode-uri';

import { fetchDataProviders } from './customData.js';
import { getLanguageModelCache } from './languageModelCache.js';
import { getRequestService, RequestService } from './requests.js';
import { getDocumentContext } from './utils/documentContext.js';
import { runSafeAsync } from './utils/runner.js';
import {
    DiagnosticsSupport,
    registerDiagnosticsPullSupport,
    registerDiagnosticsPushSupport
} from './utils/validation.js';

const CustomDataChangedNotification = new NotificationType<string[]>('css/customDataChanged');

export interface Settings {
    css: LanguageSettings;
    less: LanguageSettings;
    scss: LanguageSettings;
}

export interface RuntimeEnvironment {
    readonly file?: RequestService;
    readonly http?: RequestService;
    readonly timer: {
        setImmediate<Args extends unknown[]>(callback: (...args: Args) => void, ...args: Args): Disposable;
        setTimeout<Args extends unknown[]>(callback: (...args: Args) => void, ms: number, ...args: Args): Disposable;
    };
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
}

export function startServer(connection: Connection, runtime: RuntimeEnvironment) {
    // Create a text document manager.
    const documents = new TextDocuments(TextDocument);
    // Make the text document manager listen on the connection
    // for open, change and close text document events
    documents.listen(connection);

    const stylesheets = getLanguageModelCache<Stylesheet>(10, 60, (document) =>
        getLanguageService(document).parseStylesheet(document)
    );
    documents.onDidClose((e) => {
        stylesheets.onDocumentRemoved(e.document);
    });
    connection.onShutdown(() => {
        stylesheets.dispose();
    });

    let scopedSettingsSupport = false;
    let foldingRangeLimit = Number.MAX_VALUE;
    let workspaceFolders: WorkspaceFolder[];
    let formatterMaxNumberOfEdits = Number.MAX_VALUE;

    let dataProvidersReady: Promise<void> = Promise.resolve();

    let diagnosticsSupport: DiagnosticsSupport | undefined;

    const languageServices: { [id: string]: LanguageService } = {};

    const notReady = () => Promise.reject(new Error('Not Ready'));
    let requestService: RequestService = { getContent: notReady, stat: notReady, readDirectory: notReady };

    // After the server has started the client sends an initialize request. The server receives
    // in the passed params the rootPath of the workspace plus the client capabilities.
    connection.onInitialize((params: InitializeParams): InitializeResult => {
        const options: unknown = params.initializationOptions;
        const initializationOptions = isRecord(options) ? options : {};
        const protocols = initializationOptions.handledSchemas;
        const handledProtocols =
            Array.isArray(protocols) && protocols.every((protocol: unknown) => typeof protocol === 'string')
                ? protocols
                : undefined;
        const custom = initializationOptions.customCapabilities;
        const formatting = isRecord(custom) ? custom.rangeFormatting : undefined;
        const editLimit = isRecord(formatting) ? formatting.editLimit : undefined;

        if (!Array.isArray(params.workspaceFolders)) {
            workspaceFolders = [];
            if (params.rootPath) {
                workspaceFolders.push({ name: '', uri: URI.file(params.rootPath).toString(true) });
            }
        } else {
            workspaceFolders = params.workspaceFolders;
        }

        requestService = getRequestService(handledProtocols ?? ['file'], connection, runtime);

        const { textDocument } = params.capabilities;
        scopedSettingsSupport = params.capabilities.workspace?.configuration ?? false;
        foldingRangeLimit = textDocument?.foldingRange?.rangeLimit ?? Number.MAX_VALUE;

        formatterMaxNumberOfEdits = (typeof editLimit === 'number' && editLimit) || Number.MAX_VALUE;

        languageServices.css = getCSSLanguageService({
            fileSystemProvider: requestService,
            clientCapabilities: params.capabilities
        });
        languageServices.scss = getSCSSLanguageService({
            fileSystemProvider: requestService,
            clientCapabilities: params.capabilities
        });
        languageServices.less = getLESSLanguageService({
            fileSystemProvider: requestService,
            clientCapabilities: params.capabilities
        });

        const supportsDiagnosticPull = textDocument?.diagnostic;
        if (supportsDiagnosticPull === undefined) {
            diagnosticsSupport = registerDiagnosticsPushSupport(documents, connection, runtime, validateTextDocument);
        } else {
            diagnosticsSupport = registerDiagnosticsPullSupport(documents, connection, runtime, validateTextDocument);
        }

        const capabilities: ServerCapabilities = {
            textDocumentSync: TextDocumentSyncKind.Incremental,
            completionProvider: { resolveProvider: false, triggerCharacters: ['/', '-', ':'] },
            hoverProvider: true,
            documentSymbolProvider: true,
            referencesProvider: true,
            definitionProvider: true,
            documentHighlightProvider: true,
            documentLinkProvider: { resolveProvider: false },
            codeActionProvider: { codeActionKinds: [CodeActionKind.QuickFix] },
            renameProvider: true,
            colorProvider: {},
            foldingRangeProvider: true,
            selectionRangeProvider: true,
            diagnosticProvider: { documentSelector: null, interFileDependencies: false, workspaceDiagnostics: false },
            documentRangeFormattingProvider: initializationOptions.provideFormatter === true,
            documentFormattingProvider: initializationOptions.provideFormatter === true
        };
        return { capabilities };
    });

    function getLanguageService(document: TextDocument) {
        let service = languageServices[document.languageId];
        if (!service) {
            connection.console.log('Document type is ' + document.languageId + ', using css instead.');
            service = languageServices.css;
        }
        return service;
    }

    let documentSettings: { [key: string]: Thenable<LanguageSettings | undefined> } = {};
    // remove document settings on close
    documents.onDidClose((e) => {
        delete documentSettings[e.document.uri];
    });
    function getDocumentSettings(textDocument: TextDocument): Thenable<LanguageSettings | undefined> {
        if (scopedSettingsSupport) {
            let promise = documentSettings[textDocument.uri];
            if (promise === undefined) {
                const configRequestParam = {
                    items: [{ scopeUri: textDocument.uri, section: textDocument.languageId }]
                };
                promise = connection
                    .sendRequest(ConfigurationRequest.type, configRequestParam)
                    .then((s) => s[0] as LanguageSettings | undefined);
                documentSettings[textDocument.uri] = promise;
            }
            return promise;
        }
        return Promise.resolve(undefined);
    }

    // The settings have changed. Is send on server activation as well.
    connection.onDidChangeConfiguration((change) => {
        updateConfiguration(change.settings as { [languageId: string]: LanguageSettings });
    });

    function updateConfiguration(settings: { [languageId: string]: LanguageSettings }) {
        for (const languageId in languageServices) {
            languageServices[languageId].configure(settings[languageId]);
        }
        // reset all document settings
        documentSettings = {};
        diagnosticsSupport?.requestRefresh();
    }

    async function validateTextDocument(textDocument: TextDocument): Promise<Diagnostic[]> {
        const settingsPromise = getDocumentSettings(textDocument);
        const [settings] = await Promise.all([settingsPromise, dataProvidersReady]);

        const stylesheet = stylesheets.get(textDocument);
        return getLanguageService(textDocument).doValidation(textDocument, stylesheet, settings);
    }

    function updateDataProviders(dataPaths: string[]) {
        dataProvidersReady = fetchDataProviders(dataPaths, requestService).then((customDataProviders) => {
            for (const lang in languageServices) {
                languageServices[lang].setDataProviders(true, customDataProviders);
            }
        });
    }

    connection.onCompletion((textDocumentPosition, token) => {
        return runSafeAsync(
            runtime,
            async () => {
                const document = documents.get(textDocumentPosition.textDocument.uri);
                if (document) {
                    const [settings] = await Promise.all([getDocumentSettings(document), dataProvidersReady]);
                    const styleSheet = stylesheets.get(document);
                    const documentContext = getDocumentContext(document.uri, workspaceFolders);
                    const result = await getLanguageService(document).doComplete2(
                        document,
                        textDocumentPosition.position,
                        styleSheet,
                        documentContext,
                        settings?.completion
                    );
                    result.items = result.items.filter(
                        (item) => !item.insertTextFormat || item.insertTextFormat === InsertTextFormat.PlainText
                    );
                    return result;
                }
                return null;
            },
            null,
            `Error while computing completions for ${textDocumentPosition.textDocument.uri}`,
            token
        );
    });

    connection.onHover((textDocumentPosition, token) => {
        return runSafeAsync(
            runtime,
            async () => {
                const document = documents.get(textDocumentPosition.textDocument.uri);
                if (document) {
                    const [settings] = await Promise.all([getDocumentSettings(document), dataProvidersReady]);
                    const styleSheet = stylesheets.get(document);
                    return getLanguageService(document).doHover(
                        document,
                        textDocumentPosition.position,
                        styleSheet,
                        settings?.hover
                    );
                }
                return null;
            },
            null,
            `Error while computing hover for ${textDocumentPosition.textDocument.uri}`,
            token
        );
    });

    connection.onDocumentSymbol((documentSymbolParams, token) => {
        return runSafeAsync(
            runtime,
            async () => {
                const document = documents.get(documentSymbolParams.textDocument.uri);
                if (document) {
                    await dataProvidersReady;
                    const stylesheet = stylesheets.get(document);
                    return getLanguageService(document).findDocumentSymbols2(document, stylesheet);
                }
                return [];
            },
            [],
            `Error while computing document symbols for ${documentSymbolParams.textDocument.uri}`,
            token
        );
    });

    connection.onDefinition((documentDefinitionParams, token) => {
        return runSafeAsync(
            runtime,
            async () => {
                const document = documents.get(documentDefinitionParams.textDocument.uri);
                if (document) {
                    await dataProvidersReady;
                    const stylesheet = stylesheets.get(document);
                    return getLanguageService(document).findDefinition(
                        document,
                        documentDefinitionParams.position,
                        stylesheet
                    );
                }
                return null;
            },
            null,
            `Error while computing definitions for ${documentDefinitionParams.textDocument.uri}`,
            token
        );
    });

    connection.onDocumentHighlight((documentHighlightParams, token) => {
        return runSafeAsync(
            runtime,
            async () => {
                const document = documents.get(documentHighlightParams.textDocument.uri);
                if (document) {
                    await dataProvidersReady;
                    const stylesheet = stylesheets.get(document);
                    return getLanguageService(document).findDocumentHighlights(
                        document,
                        documentHighlightParams.position,
                        stylesheet
                    );
                }
                return [];
            },
            [],
            `Error while computing document highlights for ${documentHighlightParams.textDocument.uri}`,
            token
        );
    });

    connection.onDocumentLinks(async (documentLinkParams, token) => {
        return runSafeAsync(
            runtime,
            async () => {
                const document = documents.get(documentLinkParams.textDocument.uri);
                if (document) {
                    await dataProvidersReady;
                    const documentContext = getDocumentContext(document.uri, workspaceFolders);
                    const stylesheet = stylesheets.get(document);
                    return getLanguageService(document).findDocumentLinks2(document, stylesheet, documentContext);
                }
                return [];
            },
            [],
            `Error while computing document links for ${documentLinkParams.textDocument.uri}`,
            token
        );
    });

    connection.onReferences((referenceParams, token) => {
        return runSafeAsync(
            runtime,
            async () => {
                const document = documents.get(referenceParams.textDocument.uri);
                if (document) {
                    await dataProvidersReady;
                    const stylesheet = stylesheets.get(document);
                    return getLanguageService(document).findReferences(document, referenceParams.position, stylesheet);
                }
                return [];
            },
            [],
            `Error while computing references for ${referenceParams.textDocument.uri}`,
            token
        );
    });

    connection.onCodeAction((codeActionParams, token) => {
        return runSafeAsync(
            runtime,
            async () => {
                const document = documents.get(codeActionParams.textDocument.uri);
                if (document) {
                    await dataProvidersReady;
                    const stylesheet = stylesheets.get(document);
                    return getLanguageService(document).doCodeActions2(
                        document,
                        codeActionParams.range,
                        codeActionParams.context,
                        stylesheet
                    );
                }
                return [];
            },
            [],
            `Error while computing code actions for ${codeActionParams.textDocument.uri}`,
            token
        );
    });

    connection.onDocumentColor((params, token) => {
        return runSafeAsync(
            runtime,
            async () => {
                const document = documents.get(params.textDocument.uri);
                if (document) {
                    await dataProvidersReady;
                    const stylesheet = stylesheets.get(document);
                    return getLanguageService(document).findDocumentColors(document, stylesheet);
                }
                return [];
            },
            [],
            `Error while computing document colors for ${params.textDocument.uri}`,
            token
        );
    });

    connection.onColorPresentation((params, token) => {
        return runSafeAsync(
            runtime,
            async () => {
                const document = documents.get(params.textDocument.uri);
                if (document) {
                    await dataProvidersReady;
                    const stylesheet = stylesheets.get(document);
                    return getLanguageService(document).getColorPresentations(
                        document,
                        stylesheet,
                        params.color,
                        params.range
                    );
                }
                return [];
            },
            [],
            `Error while computing color presentations for ${params.textDocument.uri}`,
            token
        );
    });

    connection.onRenameRequest((renameParameters, token) => {
        return runSafeAsync(
            runtime,
            async () => {
                const document = documents.get(renameParameters.textDocument.uri);
                if (document) {
                    await dataProvidersReady;
                    const stylesheet = stylesheets.get(document);
                    return getLanguageService(document).doRename(
                        document,
                        renameParameters.position,
                        renameParameters.newName,
                        stylesheet
                    );
                }
                return null;
            },
            null,
            `Error while computing renames for ${renameParameters.textDocument.uri}`,
            token
        );
    });

    connection.onFoldingRanges((params, token) => {
        return runSafeAsync(
            runtime,
            async () => {
                const document = documents.get(params.textDocument.uri);
                if (document) {
                    await dataProvidersReady;
                    return getLanguageService(document).getFoldingRanges(document, { rangeLimit: foldingRangeLimit });
                }
                return null;
            },
            null,
            `Error while computing folding ranges for ${params.textDocument.uri}`,
            token
        );
    });

    connection.onSelectionRanges((params, token) => {
        return runSafeAsync(
            runtime,
            async () => {
                const document = documents.get(params.textDocument.uri);
                const positions: Position[] = params.positions;

                if (document) {
                    await dataProvidersReady;
                    const stylesheet = stylesheets.get(document);
                    return getLanguageService(document).getSelectionRanges(document, positions, stylesheet);
                }
                return [];
            },
            [],
            `Error while computing selection ranges for ${params.textDocument.uri}`,
            token
        );
    });

    function onFormat(
        textDocument: TextDocumentIdentifier,
        range: Range | undefined,
        options: FormattingOptions
    ): TextEdit[] {
        const document = documents.get(textDocument.uri);
        if (document) {
            const edits = getLanguageService(document).format(document, range ?? getFullRange(document), options);
            if (edits.length > formatterMaxNumberOfEdits) {
                const newText = TextDocument.applyEdits(document, edits);
                return [TextEdit.replace(getFullRange(document), newText)];
            }
            return edits;
        }
        return [];
    }

    connection.onDocumentRangeFormatting((formatParams, token) => {
        return runSafeAsync(
            runtime,
            () => onFormat(formatParams.textDocument, formatParams.range, formatParams.options),
            [],
            `Error while formatting range for ${formatParams.textDocument.uri}`,
            token
        );
    });

    connection.onDocumentFormatting((formatParams, token) => {
        return runSafeAsync(
            runtime,
            () => onFormat(formatParams.textDocument, undefined, formatParams.options),
            [],
            `Error while formatting ${formatParams.textDocument.uri}`,
            token
        );
    });

    connection.onNotification(CustomDataChangedNotification, updateDataProviders);

    // Listen on the connection
    connection.listen();
}

function getFullRange(document: TextDocument): Range {
    return Range.create(Position.create(0, 0), document.positionAt(document.getText().length));
}
