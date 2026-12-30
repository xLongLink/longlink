/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LanguageService as CSSLanguageService, Stylesheet } from 'vscode-css-languageservice';

import { getLanguageModelCache, LanguageModelCache } from '../languageModelCache.js';
import { CSS_STYLE_RULE, HTMLDocumentRegions } from './embeddedSupport.js';
import {
    Color,
    CompletionList,
    DocumentContext,
    LanguageMode,
    Position,
    Range,
    TextDocument,
    Workspace
} from './languageModes.js';

export function getCSSMode(
    cssLanguageService: CSSLanguageService,
    documentRegions: LanguageModelCache<HTMLDocumentRegions>,
    workspace: Workspace
): LanguageMode {
    const embeddedCSSDocuments = getLanguageModelCache<TextDocument>(10, 60, (document) =>
        documentRegions.get(document).getEmbeddedDocument('css')
    );
    const cssStylesheets = getLanguageModelCache<Stylesheet>(10, 60, (document) =>
        cssLanguageService.parseStylesheet(document)
    );

    return {
        getId() {
            return 'css';
        },
        async doValidation(document: TextDocument, settings = workspace.settings) {
            const embedded = embeddedCSSDocuments.get(document);
            return Promise.resolve(
                cssLanguageService.doValidation(embedded, cssStylesheets.get(embedded), settings && settings.css)
            );
        },
        async doComplete(
            document: TextDocument,
            position: Position,
            documentContext: DocumentContext,
            _settings = workspace.settings
        ) {
            const embedded = embeddedCSSDocuments.get(document);
            const stylesheet = cssStylesheets.get(embedded);
            return (
                (await cssLanguageService.doComplete2(
                    embedded,
                    position,
                    stylesheet,
                    documentContext,
                    _settings?.css?.completion
                )) ?? CompletionList.create()
            );
        },
        async doHover(document: TextDocument, position: Position, settings = workspace.settings) {
            const embedded = embeddedCSSDocuments.get(document);
            return Promise.resolve(
                cssLanguageService.doHover(embedded, position, cssStylesheets.get(embedded), settings?.css?.hover)
            );
        },
        async findDocumentHighlight(document: TextDocument, position: Position) {
            const embedded = embeddedCSSDocuments.get(document);
            return Promise.resolve(
                cssLanguageService.findDocumentHighlights(embedded, position, cssStylesheets.get(embedded))
            );
        },
        async findDocumentSymbols(document: TextDocument) {
            const embedded = embeddedCSSDocuments.get(document);
            return Promise.resolve(
                cssLanguageService
                    .findDocumentSymbols(embedded, cssStylesheets.get(embedded))
                    .filter((s) => s.name !== CSS_STYLE_RULE)
            );
        },
        async findDefinition(document: TextDocument, position: Position) {
            const embedded = embeddedCSSDocuments.get(document);
            return Promise.resolve(cssLanguageService.findDefinition(embedded, position, cssStylesheets.get(embedded)));
        },
        async findReferences(document: TextDocument, position: Position) {
            const embedded = embeddedCSSDocuments.get(document);
            return Promise.resolve(cssLanguageService.findReferences(embedded, position, cssStylesheets.get(embedded)));
        },
        async findDocumentColors(document: TextDocument) {
            const embedded = embeddedCSSDocuments.get(document);
            return Promise.resolve(cssLanguageService.findDocumentColors(embedded, cssStylesheets.get(embedded)));
        },
        async getColorPresentations(document: TextDocument, color: Color, range: Range) {
            const embedded = embeddedCSSDocuments.get(document);
            return Promise.resolve(
                cssLanguageService.getColorPresentations(embedded, cssStylesheets.get(embedded), color, range)
            );
        },
        async getFoldingRanges(document: TextDocument) {
            const embedded = embeddedCSSDocuments.get(document);
            return Promise.resolve(cssLanguageService.getFoldingRanges(embedded, {}));
        },
        async getSelectionRange(document: TextDocument, position: Position) {
            const embedded = embeddedCSSDocuments.get(document);
            return Promise.resolve(
                cssLanguageService.getSelectionRanges(embedded, [position], cssStylesheets.get(embedded))[0]
            );
        },
        onDocumentRemoved(document: TextDocument) {
            embeddedCSSDocuments.onDocumentRemoved(document);
            cssStylesheets.onDocumentRemoved(document);
        },
        dispose() {
            embeddedCSSDocuments.dispose();
            cssStylesheets.dispose();
        }
    };
}
