/* SPDX-License-Identifier: MIT */

import type * as lsp from 'vscode-languageserver-types';
import { MarkdownString } from '@vswork/core/common/htmlContent.js';
import {
    emmet, TextDocument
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
