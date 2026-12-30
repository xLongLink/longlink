/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    InsertTextFormat,
    CancellationToken,
    ColorPresentationRequest,
    ConfigurationParams,
    ConfigurationRequest,
    Connection,
    DidChangeWorkspaceFoldersNotification,
    Disposable,
    DocumentColorRequest,
    DocumentFormattingRequest,
    DocumentRangeFormattingRequest,
    FormattingOptions,
    InitializeParams,
    InitializeResult,
    NotificationType,
    RequestType,
    RequestType0,
    ServerCapabilities,
    TextDocumentContentParams,
    TextDocumentContentRequest,
    TextDocumentContentResult,
    TextDocuments,
    TextDocumentSyncKind,
    TextEdit
} from 'vscode-languageserver';
import { URI } from 'vscode-uri';

import { fetchHTMLDataProviders } from './customData.js';
import { format } from './modes/formatting.js';
import { getFoldingRanges } from './modes/htmlFolding.js';
import {
    ColorInformation,
    Diagnostic,
    DocumentLink,
    FILE_PROTOCOL,
    getLanguageModes,
    isCompletionItemData,
    LanguageModes,
    Position,
    Range,
    Settings,
    SymbolInformation,
    TextDocument,
    TextDocumentIdentifier,
    WorkspaceFolder
} from './modes/languageModes.js';
import { getSelectionRanges } from './modes/selectionRanges.js';
import { newSemanticTokenProvider, SemanticTokenProvider } from './modes/semanticTokens.js';
import { FileSystemProvider, getFileSystemProvider } from './requests.js';
import { pushAll } from './utils/arrays.js';
import { getDocumentContext } from './utils/documentContext.js';
import { formatError, runSafe } from './utils/runner.js';
import {
    DiagnosticsSupport,
    registerDiagnosticsPullSupport,
    registerDiagnosticsPushSupport
} from './utils/validation.js';

const CustomDataChangedNotification = new NotificationType<string[]>('html/customDataChanged');

const CustomDataContent = new RequestType<string, string, unknown>('html/customDataContent');

interface AutoInsertParams {
    /**
     * The auto insert kind
     */
    kind: 'autoQuote' | 'autoClose';
    /**
     * The text document.
     */
    textDocument: TextDocumentIdentifier;
    /**
     * The position inside the text document.
     */
    position: Position;
}

const AutoInsertRequest = new RequestType<AutoInsertParams, string | null, unknown>('html/autoInsert');

// experimental: semantic tokens
interface SemanticTokenParams {
    textDocument: TextDocumentIdentifier;
    ranges?: Range[];
}
const SemanticTokenRequest = new RequestType<SemanticTokenParams, number[] | null, unknown>('html/semanticTokens');
const SemanticTokenLegendRequest = new RequestType0<{ types: string[]; modifiers: string[] } | null, unknown>(
    'html/semanticTokenLegend'
);

export interface RuntimeEnvironment {
    fileFs?: FileSystemProvider;
    configureHttpRequests?(proxy: string | undefined, strictSSL: boolean): void;
    readonly timer: {
        setImmediate(callback: () => void): Disposable;
        setTimeout(callback: () => void, ms: number): Disposable;
    };
}

export interface CustomDataRequestService {
    getContent(uri: string): Promise<string>;
}

function readInitializationOptions(value: unknown) {
    function record(input: unknown): input is Record<string, unknown> {
        return typeof input === 'object' && input !== null;
    }
    function strings(input: unknown): string[] | undefined {
        return Array.isArray(input) && input.every((entry) => typeof entry === 'string') ? input : undefined;
    }
    const options = record(value) ? value : {};
    const languages = options.embeddedLanguages;
    const capabilities = options.customCapabilities;
    const formatting = record(capabilities) && capabilities.rangeFormatting;
    return {
        handledSchemas: strings(options.handledSchemas) ?? ['file'],
        dataPaths: strings(options.dataPaths) ?? [],
        embeddedLanguages: record(languages)
            ? { css: !!languages.css, javascript: !!languages.javascript }
            : { css: true, javascript: true },
        provideFormatter: options.provideFormatter,
        editLimit: record(formatting) && typeof formatting.editLimit === 'number' ? formatting.editLimit : undefined
    };
}

export function startServer(connection: Connection, runtime: RuntimeEnvironment) {
    // Create a text document manager.
    const documents = new TextDocuments(TextDocument);
    // Make the text document manager listen on the connection
    // for open, change and close text document events
    documents.listen(connection);

    let workspaceFolders: WorkspaceFolder[] = [];

    let languageModes: LanguageModes;

    let diagnosticsSupport: DiagnosticsSupport | undefined;

    let dynamicFormatterRegistration = false;
    let scopedSettingsSupport = false;
    let workspaceFoldersSupport = false;
    let foldingRangeLimit = Number.MAX_VALUE;
    let formatterMaxNumberOfEdits = Number.MAX_VALUE;

    const customDataRequestService: CustomDataRequestService = {
        getContent(uri: string) {
            return connection.sendRequest(CustomDataContent, uri);
        }
    };

    let globalSettings: Settings = {};
    let documentSettings: { [key: string]: Thenable<Settings> } = {};
    // remove document settings on close
    documents.onDidClose((e) => {
        delete documentSettings[e.document.uri];
    });

    function getDocumentSettings(
        textDocument: TextDocument,
        needsDocumentSettings: () => boolean
    ): Thenable<Settings | undefined> {
        if (scopedSettingsSupport && needsDocumentSettings()) {
            let promise = documentSettings[textDocument.uri];
            if (promise === undefined) {
                const scopeUri = textDocument.uri;
                const sections = ['css', 'html', 'javascript', 'js/ts'];
                const configRequestParam: ConfigurationParams = {
                    items: sections.map((section) => ({ scopeUri, section }))
                };
                promise = connection
                    .sendRequest(ConfigurationRequest.type, configRequestParam)
                    .then(
                        ([css, html, javascript, jsTs]: [
                            Settings['css']?,
                            Settings['html']?,
                            Settings['javascript']?,
                            Settings['js/ts']?,
                            ...unknown[]
                        ]) => ({ css, html, javascript, 'js/ts': jsTs })
                    );
                documentSettings[textDocument.uri] = promise;
            }
            return promise;
        }
        return Promise.resolve(undefined);
    }

    // After the server has started the client sends an initialize request. The server receives
    // in the passed params the rootPath of the workspace plus the client capabilities
    connection.onInitialize((params: InitializeParams): InitializeResult => {
        const initializationOptions = readInitializationOptions(params.initializationOptions);

        if (!Array.isArray(params.workspaceFolders)) {
            workspaceFolders = [];
            if (params.rootPath) {
                workspaceFolders.push({ name: '', uri: URI.file(params.rootPath).toString() });
            }
        } else {
            workspaceFolders = params.workspaceFolders;
        }

        const fileSystemProvider = getFileSystemProvider(initializationOptions.handledSchemas, connection, runtime);

        const workspace = {
            get settings() {
                return globalSettings;
            },
            get folders() {
                return workspaceFolders;
            }
        };

        languageModes = getLanguageModes(
            initializationOptions.embeddedLanguages,
            workspace,
            params.capabilities,
            fileSystemProvider
        );

        fetchHTMLDataProviders(initializationOptions.dataPaths, customDataRequestService)
            .then((dataProviders) => {
                languageModes.updateDataProviders(dataProviders);
            })
            .catch(console.error);

        documents.onDidClose((e) => {
            languageModes.onDocumentRemoved(e.document);
        });
        connection.onShutdown(() => {
            languageModes.dispose();
        });

        const { textDocument, workspace: workspaceCapabilities } = params.capabilities;
        dynamicFormatterRegistration =
            !!textDocument?.rangeFormatting?.dynamicRegistration &&
            typeof initializationOptions.provideFormatter !== 'boolean';
        scopedSettingsSupport = workspaceCapabilities?.configuration ?? false;
        workspaceFoldersSupport = workspaceCapabilities?.workspaceFolders ?? false;
        foldingRangeLimit = textDocument?.foldingRange?.rangeLimit ?? Number.MAX_VALUE;
        formatterMaxNumberOfEdits = initializationOptions.editLimit || Number.MAX_VALUE;

        if (textDocument?.diagnostic === undefined) {
            diagnosticsSupport = registerDiagnosticsPushSupport(documents, connection, runtime, validateTextDocument);
        } else {
            diagnosticsSupport = registerDiagnosticsPullSupport(documents, connection, runtime, validateTextDocument);
        }

        const capabilities: ServerCapabilities = {
            textDocumentSync: TextDocumentSyncKind.Incremental,
            completionProvider: { resolveProvider: true, triggerCharacters: ['.', ':', '<', '"', '=', '/'] },
            hoverProvider: true,
            documentHighlightProvider: true,
            documentRangeFormattingProvider: initializationOptions?.provideFormatter === true,
            documentFormattingProvider: initializationOptions?.provideFormatter === true,
            documentLinkProvider: { resolveProvider: false },
            documentSymbolProvider: true,
            definitionProvider: true,
            signatureHelpProvider: { triggerCharacters: ['('] },
            referencesProvider: true,
            colorProvider: {},
            foldingRangeProvider: true,
            selectionRangeProvider: true,
            renameProvider: true,
            linkedEditingRangeProvider: true,
            diagnosticProvider: { documentSelector: null, interFileDependencies: false, workspaceDiagnostics: false },
            workspace: { textDocumentContent: { schemes: [FILE_PROTOCOL] } }
        };
        return { capabilities };
    });

    connection.onInitialized(() => {
        if (workspaceFoldersSupport) {
            connection.client
                .register(DidChangeWorkspaceFoldersNotification.type)
                .catch((error) => connection.console.error(String(error)));

            connection.onNotification(DidChangeWorkspaceFoldersNotification.type, (e) => {
                const toAdd = e.event.added;
                const toRemove = e.event.removed;
                const updatedFolders = [];
                if (workspaceFolders) {
                    for (const folder of workspaceFolders) {
                        if (!toRemove.some((r) => r.uri === folder.uri) && !toAdd.some((r) => r.uri === folder.uri)) {
                            updatedFolders.push(folder);
                        }
                    }
                }
                workspaceFolders = updatedFolders.concat(toAdd);
                diagnosticsSupport?.requestRefresh();
            });
        }
    });

    let formatterRegistrations: Thenable<Disposable>[] | null = null;

    // The settings have changed. Is send on server activation as well.
    connection.onDidChangeConfiguration((change: { settings: Settings }) => {
        globalSettings = change.settings;
        documentSettings = {}; // reset all document settings
        diagnosticsSupport?.requestRefresh();

        // dynamically enable & disable the formatter
        if (dynamicFormatterRegistration) {
            const enableFormatter = globalSettings?.html?.format?.enable;
            if (enableFormatter) {
                if (!formatterRegistrations) {
                    const documentSelector = [{ language: 'html' }, { language: 'handlebars' }];
                    formatterRegistrations = [
                        connection.client.register(DocumentRangeFormattingRequest.type, { documentSelector }),
                        connection.client.register(DocumentFormattingRequest.type, { documentSelector })
                    ];
                }
            } else if (formatterRegistrations) {
                formatterRegistrations.forEach((p) => {
                    Promise.resolve(p)
                        .then((r) => r.dispose())
                        .catch(console.error);
                });
                formatterRegistrations = null;
            }
        }
    });

    function isValidationEnabled(languageId: string, settings: Settings = globalSettings) {
        const validationSettings = settings?.html?.validate;
        if (validationSettings) {
            return (
                (languageId === 'css' && validationSettings.styles !== false) ||
                (languageId === 'javascript' && validationSettings.scripts !== false)
            );
        }
        return true;
    }

    async function validateTextDocument(textDocument: TextDocument): Promise<Diagnostic[]> {
        try {
            const version = textDocument.version;
            const diagnostics: Diagnostic[] = [];
            if (textDocument.languageId === 'html') {
                const modes = languageModes.getAllModesInDocument(textDocument);
                const settings = await getDocumentSettings(textDocument, () => modes.some((m) => !!m.doValidation));
                const latestTextDocument = documents.get(textDocument.uri);
                if (latestTextDocument && latestTextDocument.version === version) {
                    // check no new version has come in after in after the async op
                    for (const mode of modes) {
                        if (mode.doValidation && isValidationEnabled(mode.getId(), settings)) {
                            pushAll(diagnostics, await mode.doValidation(latestTextDocument, settings));
                        }
                    }
                    return diagnostics;
                }
            }
        } catch (e) {
            connection.console.error(formatError(`Error while validating ${textDocument.uri}`, e));
        }
        return [];
    }

    connection.onCompletion(async (textDocumentPosition, token) => {
        return runSafe(
            runtime,
            async () => {
                const document = documents.get(textDocumentPosition.textDocument.uri);
                if (!document) {
                    return null;
                }
                const mode = languageModes.getModeAtPosition(document, textDocumentPosition.position);
                if (!mode || !mode.doComplete) {
                    return { isIncomplete: true, items: [] };
                }
                const doComplete = mode.doComplete;

                const settings = await getDocumentSettings(document, () => doComplete.length > 2);
                const documentContext = getDocumentContext(document.uri, workspaceFolders);
                const result = await doComplete(document, textDocumentPosition.position, documentContext, settings);
                result.items = result.items.filter(
                    (item) => !item.insertTextFormat || item.insertTextFormat === InsertTextFormat.PlainText
                );
                return result;
            },
            null,
            `Error while computing completions for ${textDocumentPosition.textDocument.uri}`,
            token
        );
    });

    connection.onCompletionResolve((item, token) => {
        return runSafe(
            runtime,
            async () => {
                const data: unknown = item.data;
                if (isCompletionItemData(data)) {
                    const mode = languageModes.getMode(data.languageId);
                    const document = documents.get(data.uri);
                    if (mode && mode.doResolve && document) {
                        return mode.doResolve(document, item);
                    }
                }
                return item;
            },
            item,
            `Error while resolving completion proposal`,
            token
        );
    });

    connection.onHover((textDocumentPosition, token) => {
        return runSafe(
            runtime,
            async () => {
                const document = documents.get(textDocumentPosition.textDocument.uri);
                if (document) {
                    const mode = languageModes.getModeAtPosition(document, textDocumentPosition.position);
                    const doHover = mode?.doHover;
                    if (doHover) {
                        const settings = await getDocumentSettings(document, () => doHover.length > 2);
                        return doHover(document, textDocumentPosition.position, settings);
                    }
                }
                return null;
            },
            null,
            `Error while computing hover for ${textDocumentPosition.textDocument.uri}`,
            token
        );
    });

    connection.onDocumentHighlight((documentHighlightParams, token) => {
        return runSafe(
            runtime,
            async () => {
                const document = documents.get(documentHighlightParams.textDocument.uri);
                if (document) {
                    const mode = languageModes.getModeAtPosition(document, documentHighlightParams.position);
                    if (mode && mode.findDocumentHighlight) {
                        return mode.findDocumentHighlight(document, documentHighlightParams.position);
                    }
                }
                return [];
            },
            [],
            `Error while computing document highlights for ${documentHighlightParams.textDocument.uri}`,
            token
        );
    });

    connection.onDefinition((definitionParams, token) => {
        return runSafe(
            runtime,
            async () => {
                const document = documents.get(definitionParams.textDocument.uri);
                if (document) {
                    const mode = languageModes.getModeAtPosition(document, definitionParams.position);
                    if (mode && mode.findDefinition) {
                        return mode.findDefinition(document, definitionParams.position);
                    }
                }
                return [];
            },
            null,
            `Error while computing definitions for ${definitionParams.textDocument.uri}`,
            token
        );
    });

    connection.onReferences((referenceParams, token) => {
        return runSafe(
            runtime,
            async () => {
                const document = documents.get(referenceParams.textDocument.uri);
                if (document) {
                    const mode = languageModes.getModeAtPosition(document, referenceParams.position);
                    if (mode && mode.findReferences) {
                        return mode.findReferences(document, referenceParams.position);
                    }
                }
                return [];
            },
            [],
            `Error while computing references for ${referenceParams.textDocument.uri}`,
            token
        );
    });

    connection.onSignatureHelp((signatureHelpParms, token) => {
        return runSafe(
            runtime,
            async () => {
                const document = documents.get(signatureHelpParms.textDocument.uri);
                if (document) {
                    const mode = languageModes.getModeAtPosition(document, signatureHelpParms.position);
                    if (mode && mode.doSignatureHelp) {
                        return mode.doSignatureHelp(document, signatureHelpParms.position);
                    }
                }
                return null;
            },
            null,
            `Error while computing signature help for ${signatureHelpParms.textDocument.uri}`,
            token
        );
    });

    async function onFormat(
        textDocument: TextDocumentIdentifier,
        range: Range | undefined,
        options: FormattingOptions
    ): Promise<TextEdit[]> {
        const document = documents.get(textDocument.uri);
        if (document) {
            let settings = await getDocumentSettings(document, () => true);
            if (!settings) {
                settings = globalSettings;
            }
            const unformattedTags = settings?.html?.format?.unformatted || '';
            const enabledModes = {
                css: !unformattedTags.match(/\bstyle\b/),
                javascript: !unformattedTags.match(/\bscript\b/)
            };

            const edits = await format(
                languageModes,
                document,
                range ?? getFullRange(document),
                options,
                settings,
                enabledModes
            );
            if (edits.length > formatterMaxNumberOfEdits) {
                const newText = TextDocument.applyEdits(document, edits);
                return [TextEdit.replace(getFullRange(document), newText)];
            }
            return edits;
        }
        return [];
    }

    connection.onDocumentRangeFormatting((formatParams, token) => {
        return runSafe(
            runtime,
            () => onFormat(formatParams.textDocument, formatParams.range, formatParams.options),
            [],
            `Error while formatting range for ${formatParams.textDocument.uri}`,
            token
        );
    });

    connection.onDocumentFormatting((formatParams, token) => {
        return runSafe(
            runtime,
            () => onFormat(formatParams.textDocument, undefined, formatParams.options),
            [],
            `Error while formatting ${formatParams.textDocument.uri}`,
            token
        );
    });

    connection.onDocumentLinks((documentLinkParam, token) => {
        return runSafe(
            runtime,
            async () => {
                const document = documents.get(documentLinkParam.textDocument.uri);
                const links: DocumentLink[] = [];
                if (document) {
                    const documentContext = getDocumentContext(document.uri, workspaceFolders);
                    for (const m of languageModes.getAllModesInDocument(document)) {
                        if (m.findDocumentLinks) {
                            pushAll(links, await m.findDocumentLinks(document, documentContext));
                        }
                    }
                }
                return links;
            },
            [],
            `Error while document links for ${documentLinkParam.textDocument.uri}`,
            token
        );
    });

    connection.onDocumentSymbol((documentSymbolParms, token) => {
        return runSafe(
            runtime,
            async () => {
                const document = documents.get(documentSymbolParms.textDocument.uri);
                const symbols: SymbolInformation[] = [];
                if (document) {
                    for (const m of languageModes.getAllModesInDocument(document)) {
                        if (m.findDocumentSymbols) {
                            pushAll(symbols, await m.findDocumentSymbols(document));
                        }
                    }
                }
                return symbols;
            },
            [],
            `Error while computing document symbols for ${documentSymbolParms.textDocument.uri}`,
            token
        );
    });

    connection.onRequest(DocumentColorRequest.type, (params, token) => {
        return runSafe(
            runtime,
            async () => {
                const infos: ColorInformation[] = [];
                const document = documents.get(params.textDocument.uri);
                if (document) {
                    for (const m of languageModes.getAllModesInDocument(document)) {
                        if (m.findDocumentColors) {
                            pushAll(infos, await m.findDocumentColors(document));
                        }
                    }
                }
                return infos;
            },
            [],
            `Error while computing document colors for ${params.textDocument.uri}`,
            token
        );
    });

    connection.onRequest(ColorPresentationRequest.type, (params, token) => {
        return runSafe(
            runtime,
            async () => {
                const document = documents.get(params.textDocument.uri);
                if (document) {
                    const mode = languageModes.getModeAtPosition(document, params.range.start);
                    if (mode && mode.getColorPresentations) {
                        return mode.getColorPresentations(document, params.color, params.range);
                    }
                }
                return [];
            },
            [],
            `Error while computing color presentations for ${params.textDocument.uri}`,
            token
        );
    });

    connection.onRequest(AutoInsertRequest, (params, token) => {
        return runSafe(
            runtime,
            async () => {
                const document = documents.get(params.textDocument.uri);
                if (document) {
                    const pos = params.position;
                    if (pos.character > 0) {
                        const mode = languageModes.getModeAtPosition(
                            document,
                            Position.create(pos.line, pos.character - 1)
                        );
                        if (mode && mode.doAutoInsert) {
                            return mode.doAutoInsert(document, pos, params.kind);
                        }
                    }
                }
                return null;
            },
            null,
            `Error while computing auto insert actions for ${params.textDocument.uri}`,
            token
        );
    });

    connection.onFoldingRanges((params, token) => {
        return runSafe(
            runtime,
            async () => {
                const document = documents.get(params.textDocument.uri);
                if (document) {
                    return getFoldingRanges(languageModes, document, foldingRangeLimit, token);
                }
                return null;
            },
            null,
            `Error while computing folding regions for ${params.textDocument.uri}`,
            token
        );
    });

    connection.onSelectionRanges((params, token) => {
        return runSafe(
            runtime,
            async () => {
                const document = documents.get(params.textDocument.uri);
                if (document) {
                    return getSelectionRanges(languageModes, document, params.positions);
                }
                return [];
            },
            [],
            `Error while computing selection ranges for ${params.textDocument.uri}`,
            token
        );
    });

    connection.onRenameRequest((params, token) => {
        return runSafe(
            runtime,
            async () => {
                const document = documents.get(params.textDocument.uri);
                const position: Position = params.position;

                if (document) {
                    const mode = languageModes.getModeAtPosition(document, params.position);

                    if (mode && mode.doRename) {
                        return mode.doRename(document, position, params.newName);
                    }
                }
                return null;
            },
            null,
            `Error while computing rename for ${params.textDocument.uri}`,
            token
        );
    });

    connection.languages.onLinkedEditingRange((params, token) => {
        return runSafe(
            runtime,
            async () => {
                const document = documents.get(params.textDocument.uri);
                if (document) {
                    const pos = params.position;
                    if (pos.character > 0) {
                        const mode = languageModes.getModeAtPosition(
                            document,
                            Position.create(pos.line, pos.character - 1)
                        );
                        if (mode && mode.doLinkedEditing) {
                            const ranges = await mode.doLinkedEditing(document, pos);
                            if (ranges) {
                                return { ranges };
                            }
                        }
                    }
                }
                return null;
            },
            null,
            `Error while computing synced regions for ${params.textDocument.uri}`,
            token
        );
    });

    let semanticTokensProvider: SemanticTokenProvider | undefined;
    function getSemanticTokenProvider() {
        if (!semanticTokensProvider) {
            semanticTokensProvider = newSemanticTokenProvider(languageModes);
        }
        return semanticTokensProvider;
    }

    connection.onRequest(SemanticTokenRequest, (params, token) => {
        return runSafe(
            runtime,
            async () => {
                const document = documents.get(params.textDocument.uri);
                if (document) {
                    return getSemanticTokenProvider().getSemanticTokens(document, params.ranges);
                }
                return null;
            },
            null,
            `Error while computing semantic tokens for ${params.textDocument.uri}`,
            token
        );
    });

    connection.onRequest(SemanticTokenLegendRequest, (token) => {
        return runSafe(
            runtime,
            () => Promise.resolve(getSemanticTokenProvider().legend),
            null,
            `Error while computing semantic tokens legend`,
            token
        );
    });

    connection.onNotification(CustomDataChangedNotification, (dataPaths) => {
        fetchHTMLDataProviders(dataPaths, customDataRequestService)
            .then((dataProviders) => {
                languageModes.updateDataProviders(dataProviders);
            })
            .catch(console.error);
    });

    connection.onRequest(
        TextDocumentContentRequest.type,
        (params: TextDocumentContentParams, token: CancellationToken) => {
            return runSafe<TextDocumentContentResult>(
                runtime,
                async () => {
                    for (const languageMode of languageModes.getAllModes()) {
                        const content = await languageMode.getTextDocumentContent?.(params.uri);
                        if (content) {
                            return { text: content };
                        }
                    }
                    return { text: '' };
                },
                { text: '' },
                `Error while computing text document content for ${params.uri}`,
                token
            );
        }
    );

    // Listen on the connection
    connection.listen();
}

function getFullRange(document: TextDocument): Range {
    return Range.create(Position.create(0, 0), document.positionAt(document.getText().length));
}
