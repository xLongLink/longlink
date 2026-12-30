/* SPDX-License-Identifier: MIT */

import type * as lsp from 'vscode-languageserver-types';
import type { DocumentContext } from 'vscode-css-languageservice';
import { MarkdownString } from '@vswork/core/common/htmlContent.js';
import { URI } from '@vswork/core/common/uri.js';
import {
    emmet, getCSSLanguageService, getDocumentRegions, getLESSLanguageService, getSCSSLanguageService,
    htmlService, jsonService, TextDocument
} from '@vswork/core/common/webLanguages.js';
import { IPosition } from '@vswork/editor/common/core/position.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { CompletionItem, CompletionItemKind, DocumentSymbol } from '@vswork/editor/common/languages.js';
import { ITextModel } from '@vswork/editor/common/model.js';

export const markup = ['html', 'handlebars'];
export const stylesheets = ['css', 'scss', 'less'];
export const languages = [...markup, ...stylesheets, 'json', 'jsonc'];

export function position(p: IPosition) {
    return { line: p.lineNumber - 1, character: p.column - 1 };
}

export function range({ start, end }: lsp.Range) {
    return new Range(start.line + 1, start.character + 1, end.line + 1, end.character + 1);
}

export function textEdit(edit: lsp.TextEdit) {
    return { range: range(edit.range), text: edit.newText };
}

export function symbol(item: lsp.DocumentSymbol): DocumentSymbol {
    return {
        name: item.name, detail: item.detail ?? '', kind: item.kind - 1, tags: [],
        range: range(item.range), selectionRange: range(item.selectionRange), children: item.children?.map(symbol)
    };
}

export function markdown(value: lsp.MarkupContent | lsp.MarkedString) {
    if (typeof value === 'string') return new MarkdownString(value);
    if ('language' in value) return new MarkdownString().appendCodeblock(value.language, value.value);
    return value.kind === 'plaintext' ? new MarkdownString().appendText(value.value) : new MarkdownString(value.value);
}

export function completion(item: lsp.CompletionItem, fallback: Range): CompletionItem {
    const edit = item.textEdit;
    const text = edit?.newText ?? item.insertText ?? item.label;
    // The workbench accepts plain text edits. Keep placeholder defaults without inserting tab-stop syntax.
    const insertText = item.insertTextFormat === 2
        ? text.replace(/\\([$}\\])|\$\{\d+(?::([^}]*))?\}|\$\d+/g, (_, escaped, value) => escaped ?? value ?? '')
        : text;
    return {
        label: item.label, detail: item.detail, sortText: item.sortText, filterText: item.filterText,
        documentation: item.documentation && markdown(item.documentation),
        kind: item.kind === 10 ? CompletionItemKind.Property : item.kind === 12 ? CompletionItemKind.Value
            : item.kind === 14 ? CompletionItemKind.Keyword : CompletionItemKind.Text,
        range: edit ? range('range' in edit ? edit.range : edit.replace) : fallback,
        additionalTextEdits: item.additionalTextEdits?.map(textEdit), insertText
    };
}

export function document(model: ITextModel) {
    return TextDocument.create(model.uri.toString(), model.getLanguageId(), model.getVersionId(), model.getValue());
}

export function abbreviation(doc: TextDocument, at: lsp.Position, syntax: string, config: emmet.VSCodeEmmetConfig) {
    const extracted = emmet.extractAbbreviation(doc, at, { type: emmet.getSyntaxType(syntax), lookAhead: false });
    if (!extracted || !emmet.isAbbreviationValid(syntax, extracted.abbreviation)) return;
    const options = emmet.getExpandOptions(syntax, config, extracted.filter);
    options.options['output.field'] = (_index: number, value: string) => value;
    return { range: range(extracted.abbreviationRange), text: emmet.expandAbbreviation(extracted.abbreviation, options) };
}

export function createDocuments(json: ReturnType<typeof jsonService>) {
    const html = htmlService();
    const css = getCSSLanguageService();
    const scss = getSCSSLanguageService();
    const less = getLESSLanguageService();

    function stylesheet(doc: TextDocument) {
        const service = doc.languageId === 'scss' ? scss : doc.languageId === 'less' ? less : css;
        const tree = service.parseStylesheet(doc);
        return {
            doc, service,
            complete: (at: lsp.Position) => service.doComplete(doc, at, tree),
            hover: (at: lsp.Position) => service.doHover(doc, at, tree),
            symbols: () => service.findDocumentSymbols2(doc, tree),
            validate: () => service.doValidation(doc, tree),
            colors: () => service.findDocumentColors(doc, tree),
            presentations: (color: lsp.Color, span: lsp.Range) => service.getColorPresentations(doc, tree, color, span),
            rename: (at: lsp.Position, name: string) => service.doRename(doc, at, name, tree),
            references: (at: lsp.Position) => service.findReferences(doc, at, tree),
            links: (context: DocumentContext) => service.findDocumentLinks(doc, tree, context),
            definition(at: lsp.Position) {
                const location = service.findDefinition(doc, at, tree);
                return location ? [{ uri: URI.parse(location.uri), range: range(location.range) }] : [];
            }
        };
    }

    function parse(doc: TextDocument) {
        if (markup.includes(doc.languageId)) {
            const tree = html.parseHTMLDocument(doc);
            const regions = getDocumentRegions(html, doc);
            let styles: ReturnType<typeof stylesheet> | undefined;
            const embedded = () => styles ??= stylesheet(regions.getEmbeddedDocument('css'));
            const inStyle = (at: lsp.Position) => regions.getLanguageAtPosition(at) === 'css';
            return {
                doc, service: html, languageAt: regions.getLanguageAtPosition,
                complete: (at: lsp.Position) => inStyle(at) ? embedded().complete(at) : html.doComplete(doc, at, tree),
                hover: (at: lsp.Position) => inStyle(at) ? embedded().hover(at) : html.doHover(doc, at, tree),
                symbols: () => html.findDocumentSymbols2(doc, tree),
                validate: () => regions.getLanguagesInDocument().includes('css') ? embedded().validate() : [],
                links: (context: DocumentContext) => html.findDocumentLinks(doc, context),
                linked: (at: lsp.Position) => html.findLinkedEditingRanges(doc, at, tree),
                colors: () => embedded().colors(),
                presentations: (color: lsp.Color, span: lsp.Range) => embedded().presentations(color, span),
                rename: (at: lsp.Position, name: string) => inStyle(at)
                    ? embedded().rename(at, name) : html.doRename(doc, at, name, tree),
                definition(at: lsp.Position) {
                    if (inStyle(at)) return embedded().definition(at);
                    const target = html.findMatchingTagPosition(doc, at, tree);
                    return target ? [{ uri: URI.parse(doc.uri), range: range({ start: target, end: target }) }] : [];
                }
            };
        }
        if (doc.languageId === 'json' || doc.languageId === 'jsonc') {
            const tree = json.parseJSONDocument(doc);
            return {
                doc, service: json,
                complete: (at: lsp.Position) => json.doComplete(doc, at, tree),
                hover: (at: lsp.Position) => json.doHover(doc, at, tree),
                symbols: () => json.findDocumentSymbols2(doc, tree),
                validate: () => json.doValidation(doc, tree, doc.languageId === 'jsonc'
                    ? { comments: 'ignore', trailingCommas: 'ignore' } : { comments: 'error', trailingCommas: 'error' }),
                links: () => json.findLinks(doc, tree),
                colors: () => json.findDocumentColors(doc, tree),
                presentations: (color: lsp.Color, span: lsp.Range) => json.getColorPresentations(doc, tree, color, span),
                async definition(at: lsp.Position) {
                    const links = await json.findDefinition(doc, at, tree);
                    return links.map(link => ({ uri: URI.parse(link.targetUri), range: range(link.targetSelectionRange) }));
                }
            };
        }
        return stylesheet(doc);
    }

    const cache = new WeakMap<ITextModel, ReturnType<typeof parse>>();
    return (model: ITextModel) => {
        const current = cache.get(model);
        if (current && current.doc.version === model.getVersionId() && current.doc.languageId === model.getLanguageId()) {
            return current;
        }
        const parsed = parse(document(model));
        cache.set(model, parsed);
        return parsed;
    };
}
