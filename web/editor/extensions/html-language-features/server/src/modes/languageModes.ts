/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { FormatCodeSettings } from 'typescript';
import { getCSSLanguageService, LanguageSettings } from 'vscode-css-languageservice';
import {
    ClientCapabilities,
    ClientCapabilities as HtmlClientCapabilities,
    CompletionConfiguration,
    DocumentContext,
    getLanguageService as getHTMLLanguageService,
    HoverSettings,
    HTMLFormatConfiguration,
    IHTMLDataProvider,
    TokenType
} from 'vscode-html-languageservice';
import {
    Color,
    ColorInformation,
    ColorPresentation,
    CompletionItem,
    CompletionList,
    Definition,
    Diagnostic,
    DocumentHighlight,
    DocumentLink,
    FoldingRange,
    FormattingOptions,
    Hover,
    Location,
    Position,
    Range,
    SelectionRange,
    SignatureHelp,
    SymbolInformation,
    TextEdit,
    WorkspaceEdit,
    WorkspaceFolder
} from 'vscode-languageserver';
import { DocumentUri, TextDocument } from 'vscode-languageserver-textdocument';

import { getLanguageModelCache } from '../languageModelCache.js';
import { FileSystemProvider } from '../requests.js';
import { getCSSMode } from './cssMode.js';
import { getDocumentRegions, HTMLDocumentRegions } from './embeddedSupport.js';
import { getHTMLMode } from './htmlMode.js';
import { getJavaScriptMode } from './javascriptMode.js';

export {
    WorkspaceFolder,
    CompletionItem,
    CompletionList,
    CompletionItemKind,
    type Definition,
    Diagnostic,
    DocumentHighlight,
    DocumentHighlightKind,
    DocumentLink,
    FoldingRange,
    FoldingRangeKind,
    FormattingOptions,
    Hover,
    Location,
    Position,
    Range,
    type SignatureHelp,
    SymbolInformation,
    SymbolKind,
    TextEdit,
    Color,
    ColorInformation,
    ColorPresentation,
    WorkspaceEdit,
    SignatureInformation,
    ParameterInformation,
    DiagnosticSeverity,
    SelectionRange,
    TextDocumentIdentifier
} from 'vscode-languageserver';

export type {
    DocumentContext,
    LanguageService,
    HTMLDocument,
    HTMLFormatConfiguration
} from 'vscode-html-languageservice';
export { ClientCapabilities, TokenType };

export { TextDocument, type DocumentUri } from 'vscode-languageserver-textdocument';

export interface Settings {
    readonly css?: LanguageSettings;
    readonly html?: {
        format?: HTMLFormatConfiguration & { enable?: boolean };
        validate?: { styles?: boolean; scripts?: boolean };
        hover?: HoverSettings;
        suggest?: CompletionConfiguration;
        completion?: CompletionConfiguration;
        autoClosingTags?: boolean;
    };
    readonly javascript?: { format?: FormatCodeSettings };
    readonly 'js/ts'?: { implicitProjectConfig?: { experimentalDecorators?: boolean; strictNullChecks?: boolean } };
}

export interface Workspace {
    readonly settings: Settings;
    readonly folders: WorkspaceFolder[];
}

export interface SemanticTokenData {
    start: Position;
    length: number;
    typeIdx: number;
    modifierSet: number;
}

export type CompletionItemData = { languageId: string; uri: string; offset: number };

export function isCompletionItemData(value: unknown): value is CompletionItemData {
    return (
        typeof value === 'object' &&
        value !== null &&
        'languageId' in value &&
        'uri' in value &&
        'offset' in value &&
        typeof value.languageId === 'string' &&
        typeof value.uri === 'string' &&
        typeof value.offset === 'number'
    );
}

export interface LanguageMode {
    getId(): string;
    getSelectionRange?: (document: TextDocument, position: Position) => Promise<SelectionRange>;
    doValidation?: (document: TextDocument, settings?: Settings) => Promise<Diagnostic[]>;
    doComplete?: (
        document: TextDocument,
        position: Position,
        documentContext: DocumentContext,
        settings?: Settings
    ) => Promise<CompletionList>;
    doResolve?: (document: TextDocument, item: CompletionItem) => Promise<CompletionItem>;
    doHover?: (document: TextDocument, position: Position, settings?: Settings) => Promise<Hover | null>;
    doSignatureHelp?: (document: TextDocument, position: Position) => Promise<SignatureHelp | null>;
    doRename?: (document: TextDocument, position: Position, newName: string) => Promise<WorkspaceEdit | null>;
    doLinkedEditing?: (document: TextDocument, position: Position) => Promise<Range[] | null>;
    findDocumentHighlight?: (document: TextDocument, position: Position) => Promise<DocumentHighlight[]>;
    findDocumentSymbols?: (document: TextDocument) => Promise<SymbolInformation[]>;
    findDocumentLinks?: (document: TextDocument, documentContext: DocumentContext) => Promise<DocumentLink[]>;
    findDefinition?: (document: TextDocument, position: Position) => Promise<Definition | null>;
    findReferences?: (document: TextDocument, position: Position) => Promise<Location[]>;
    format?: (
        document: TextDocument,
        range: Range,
        options: FormattingOptions,
        settings?: Settings
    ) => Promise<TextEdit[]>;
    findDocumentColors?: (document: TextDocument) => Promise<ColorInformation[]>;
    getColorPresentations?: (document: TextDocument, color: Color, range: Range) => Promise<ColorPresentation[]>;
    doAutoInsert?: (
        document: TextDocument,
        position: Position,
        kind: 'autoClose' | 'autoQuote'
    ) => Promise<string | null>;
    findMatchingTagPosition?: (document: TextDocument, position: Position) => Promise<Position | null>;
    getFoldingRanges?: (document: TextDocument) => Promise<FoldingRange[]>;
    onDocumentRemoved(document: TextDocument): void;
    getSemanticTokens?(document: TextDocument): Promise<SemanticTokenData[]>;
    getSemanticTokenLegend?(): { types: string[]; modifiers: string[] };
    getTextDocumentContent?(uri: DocumentUri): Promise<string | undefined>;
    dispose(): void;
}

export interface LanguageModes {
    updateDataProviders(dataProviders: IHTMLDataProvider[]): void;
    getModeAtPosition(document: TextDocument, position: Position): LanguageMode | undefined;
    getModesInRange(document: TextDocument, range: Range): LanguageModeRange[];
    getAllModes(): LanguageMode[];
    getAllModesInDocument(document: TextDocument): LanguageMode[];
    getMode(languageId: string): LanguageMode | undefined;
    onDocumentRemoved(document: TextDocument): void;
    dispose(): void;
}

export interface LanguageModeRange extends Range {
    mode: LanguageMode | undefined;
    attributeValue?: boolean;
}

export const FILE_PROTOCOL = 'html-server';

export function getLanguageModes(
    supportedLanguages: { [languageId: string]: boolean },
    workspace: Workspace,
    clientCapabilities: HtmlClientCapabilities,
    requestService: FileSystemProvider
): LanguageModes {
    const htmlLanguageService = getHTMLLanguageService({ clientCapabilities, fileSystemProvider: requestService });
    const cssLanguageService = getCSSLanguageService({ clientCapabilities, fileSystemProvider: requestService });

    const documentRegions = getLanguageModelCache<HTMLDocumentRegions>(10, 60, (document) =>
        getDocumentRegions(htmlLanguageService, document)
    );

    const modes = new Map<string, LanguageMode>();
    modes.set('html', getHTMLMode(htmlLanguageService, workspace));
    if (supportedLanguages.css) {
        modes.set('css', getCSSMode(cssLanguageService, documentRegions, workspace));
    }
    if (supportedLanguages.javascript) {
        modes.set('javascript', getJavaScriptMode(documentRegions, 'javascript', workspace));
        modes.set('typescript', getJavaScriptMode(documentRegions, 'typescript', workspace));
    }
    return {
        updateDataProviders(dataProviders: IHTMLDataProvider[]): void {
            htmlLanguageService.setDataProviders(true, dataProviders);
        },
        getModeAtPosition(document: TextDocument, position: Position): LanguageMode | undefined {
            const languageId = documentRegions.get(document).getLanguageAtPosition(position);
            if (languageId) {
                return modes.get(languageId);
            }
            return undefined;
        },
        getModesInRange(document: TextDocument, range: Range): LanguageModeRange[] {
            return documentRegions
                .get(document)
                .getLanguageRanges(range)
                .map((r): LanguageModeRange => {
                    return {
                        start: r.start,
                        end: r.end,
                        mode: r.languageId ? modes.get(r.languageId) : undefined,
                        attributeValue: r.attributeValue
                    };
                });
        },
        getAllModesInDocument(document: TextDocument): LanguageMode[] {
            const result = [];
            for (const languageId of documentRegions.get(document).getLanguagesInDocument()) {
                const mode = modes.get(languageId);
                if (mode) {
                    result.push(mode);
                }
            }
            return result;
        },
        getAllModes(): LanguageMode[] {
            return Array.from(modes.values());
        },
        getMode(languageId: string) {
            return modes.get(languageId);
        },
        onDocumentRemoved(document: TextDocument) {
            documentRegions.onDocumentRemoved(document);
            for (const mode of modes.values()) {
                mode.onDocumentRemoved(document);
            }
        },
        dispose(): void {
            documentRegions.dispose();
            for (const mode of modes.values()) {
                mode.dispose();
            }
            modes.clear();
        }
    };
}
