/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getLanguageModelCache } from '../languageModelCache.js';
import {
    DocumentContext,
    FoldingRange,
    FormattingOptions,
    HTMLDocument,
    HTMLFormatConfiguration,
    LanguageMode,
    LanguageService as HTMLLanguageService,
    Position,
    Range,
    SelectionRange,
    Settings,
    TextDocument,
    Workspace
} from './languageModes.js';

export function getHTMLMode(htmlLanguageService: HTMLLanguageService, workspace: Workspace): LanguageMode {
    const htmlDocuments = getLanguageModelCache<HTMLDocument>(10, 60, (document) =>
        htmlLanguageService.parseHTMLDocument(document)
    );
    return {
        getId() {
            return 'html';
        },
        async getSelectionRange(document: TextDocument, position: Position): Promise<SelectionRange> {
            return Promise.resolve(htmlLanguageService.getSelectionRanges(document, [position])[0]);
        },
        doComplete(
            document: TextDocument,
            position: Position,
            documentContext: DocumentContext,
            settings = workspace.settings
        ) {
            const htmlSettings = settings?.html;
            const options = { ...htmlSettings?.suggest };
            options.hideAutoCompleteProposals = htmlSettings?.autoClosingTags === true;
            options.attributeDefaultValue = htmlSettings?.completion?.attributeDefaultValue ?? 'doublequotes';

            const htmlDocument = htmlDocuments.get(document);
            const completionList = htmlLanguageService.doComplete2(
                document,
                position,
                htmlDocument,
                documentContext,
                options
            );
            return completionList;
        },
        async doHover(document: TextDocument, position: Position, settings?: Settings) {
            return Promise.resolve(
                htmlLanguageService.doHover(document, position, htmlDocuments.get(document), settings?.html?.hover)
            );
        },
        async findDocumentHighlight(document: TextDocument, position: Position) {
            return Promise.resolve(
                htmlLanguageService.findDocumentHighlights(document, position, htmlDocuments.get(document))
            );
        },
        async findDocumentLinks(document: TextDocument, documentContext: DocumentContext) {
            return Promise.resolve(htmlLanguageService.findDocumentLinks(document, documentContext));
        },
        async findDocumentSymbols(document: TextDocument) {
            return Promise.resolve(htmlLanguageService.findDocumentSymbols(document, htmlDocuments.get(document)));
        },
        async format(
            document: TextDocument,
            range: Range,
            formatParams: FormattingOptions,
            settings = workspace.settings
        ) {
            const formatSettings: HTMLFormatConfiguration = { ...settings?.html?.format };
            if (formatSettings.contentUnformatted) {
                formatSettings.contentUnformatted = formatSettings.contentUnformatted + ',script';
            } else {
                formatSettings.contentUnformatted = 'script';
            }
            Object.assign(formatSettings, formatParams);
            return Promise.resolve(htmlLanguageService.format(document, range, formatSettings));
        },
        async getFoldingRanges(document: TextDocument): Promise<FoldingRange[]> {
            return Promise.resolve(htmlLanguageService.getFoldingRanges(document));
        },
        async doAutoInsert(
            document: TextDocument,
            position: Position,
            kind: 'autoQuote' | 'autoClose',
            settings = workspace.settings
        ) {
            const offset = document.offsetAt(position);
            const text = document.getText();
            if (kind === 'autoQuote') {
                if (offset > 0 && text.charAt(offset - 1) === '=') {
                    const htmlSettings = settings?.html;
                    const options = { ...htmlSettings?.suggest };
                    options.attributeDefaultValue = htmlSettings?.completion?.attributeDefaultValue ?? 'doublequotes';

                    return Promise.resolve(
                        htmlLanguageService.doQuoteComplete(document, position, htmlDocuments.get(document), options)
                    );
                }
            } else if (kind === 'autoClose') {
                if (offset > 0 && text.charAt(offset - 1).match(/[>/]/g)) {
                    return Promise.resolve(
                        htmlLanguageService.doTagComplete(document, position, htmlDocuments.get(document))
                    );
                }
            }
            return Promise.resolve(null);
        },
        async doRename(document: TextDocument, position: Position, newName: string) {
            const htmlDocument = htmlDocuments.get(document);
            return Promise.resolve(htmlLanguageService.doRename(document, position, newName, htmlDocument));
        },
        onDocumentRemoved(document: TextDocument) {
            htmlDocuments.onDocumentRemoved(document);
        },
        async findMatchingTagPosition(document: TextDocument, position: Position) {
            const htmlDocument = htmlDocuments.get(document);
            return Promise.resolve(htmlLanguageService.findMatchingTagPosition(document, position, htmlDocument));
        },
        async doLinkedEditing(document: TextDocument, position: Position) {
            const htmlDocument = htmlDocuments.get(document);
            return Promise.resolve(htmlLanguageService.findLinkedEditingRanges(document, position, htmlDocument));
        },
        dispose() {
            htmlDocuments.dispose();
        }
    };
}
