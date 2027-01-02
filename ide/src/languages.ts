/* SPDX-License-Identifier: MIT */

import { getCSSLanguageService, getLESSLanguageService, getSCSSLanguageService, type DocumentContext } from 'vscode-css-languageservice';
import * as htmlLanguage from 'vscode-html-languageservice';
import * as jsonLanguage from 'vscode-json-languageservice';
import { TextDocument } from 'vscode-languageserver-textdocument';
import * as lsp from 'vscode-languageserver-types';

import { getDocumentContext } from './documentContext';
import { getDocumentRegions } from './embeddedSupport';
import type { LanguageRequest, Reply } from './protocol';

function parser(json: jsonLanguage.LanguageService) {
    const html = htmlLanguage.getLanguageService();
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
            references(at: lsp.Position, includeDeclaration: boolean) {
                const locations = service.findReferences(doc, at, tree);
                const declaration = !includeDeclaration && service.findDefinition(doc, at, tree);
                if (!declaration) return locations;
                const { start, end } = declaration.range;
                return locations.filter(location => location.uri !== declaration.uri ||
                    doc.offsetAt(location.range.start) < doc.offsetAt(start) || doc.offsetAt(location.range.end) > doc.offsetAt(end));
            },
            links: (context: DocumentContext) => service.findDocumentLinks(doc, tree, context),
            definition(at: lsp.Position) {
                const location = service.findDefinition(doc, at, tree);
                return location ? [location] : [];
            }
        };
    }

    function parse(doc: TextDocument) {
        if (doc.languageId === 'html' || doc.languageId === 'handlebars') {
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
                    return target ? [{ uri: doc.uri, range: { start: target, end: target } }] : [];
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
                    return links.map(link => ({ uri: link.targetUri, range: link.targetSelectionRange }));
                }
            };
        }
        return stylesheet(doc);
    }

    return parse;
}

type Parsed = ReturnType<ReturnType<typeof parser>>;

function words(text: string, language: unknown): string[] {
    const unique = new Set<string>();
    const pattern = typeof language === 'string' && ['javascript', 'javascriptreact', 'typescript', 'typescriptreact'].includes(language)
        ? /-?\d*\.\d\w*|[^\s`~!@%^&*()=+[\]{}\\|;:'",.<>/?-]+/g
        : /-?\d*\.\d\w*|[^\s`~!@#$%^&*()=+[\]{}\\|;:'",.<>/?-]+/g;
    for (const [word] of text.matchAll(pattern)) {
        if (Number.isNaN(Number(word))) unique.add(word);
        if (unique.size === 10000) break;
    }
    return [...unique];
}

function analyze(parsed: Parsed, request: LanguageRequest, json: jsonLanguage.LanguageService) {
    const { doc, service } = parsed;
    const { action, range, position, options, color, name, folder } = request;
    switch (action) {
        case 'validate': return parsed.validate();
        case 'symbols': return parsed.symbols();
        case 'colors': return parsed.colors();
        case 'folding': return service.getFoldingRanges(doc);
        case 'links': return parsed.links(getDocumentContext(doc.uri, folder ? [{ uri: folder, name: '' }] : []));
        case 'presentations':
            if (!lsp.Range.is(range) || !lsp.Color.is(color)) throw new Error('Invalid color');
            return parsed.presentations(color, range);
        case 'format':
        case 'sort': {
            if (!lsp.FormattingOptions.is(options) || !Number.isInteger(options.tabSize) || options.tabSize < 1 || options.tabSize > 128) {
                throw new Error('Invalid formatting options');
            }
            const format = { tabSize: options.tabSize, insertSpaces: options.insertSpaces };
            if (action === 'sort' && (doc.languageId === 'json' || doc.languageId === 'jsonc')) return json.sort(doc, format);
            if (!lsp.Range.is(range)) throw new Error('Invalid range');
            return service.format(doc, range, format);
        }
    }
    if (!lsp.Position.is(position)) throw new Error('Invalid position');
    switch (action) {
        case 'complete': return parsed.complete(position);
        case 'hover': return parsed.hover(position);
        case 'definition': return parsed.definition(position);
        case 'languageAt': return 'languageAt' in parsed ? parsed.languageAt?.(position) : doc.languageId;
        case 'linked': return 'linked' in parsed ? parsed.linked?.(position) : [];
        case 'references': return 'references' in parsed ? parsed.references(position, options?.includeDeclaration === true) : [];
        case 'rename': return name && parsed.rename?.(position, name)?.changes?.[doc.uri] || [];
    }
}

export class Languages {
    private readonly documents = new Map<string, { doc: TextDocument; parsed?: Parsed }>();
    private readonly schemas = new Map<string, string>();
    private readonly json = jsonLanguage.getLanguageService({
        schemaRequestService: async uri => {
            const content = this.schemas.get(uri);
            if (content === undefined) throw new Error(`Unknown workspace schema: ${uri}`);
            return content;
        }
    });
    private readonly parse = parser(this.json);

    async handle(request: LanguageRequest): Promise<Reply> {
        const { uri, action, version, language, base, changes, schemas } = request;
        if (action === 'close') {
            this.documents.delete(uri);
            return { ok: true };
        }
        if (language === 'plaintext' && action !== 'words') return { error: 'Unsupported plaintext action.' };
        const limit = action === 'words' ? 16777216 : 4194304;
        try {
            if (schemas) {
                const active = new Set(schemas.map(schema => schema.uri));
                for (const uri of this.schemas.keys()) {
                    if (!active.has(uri)) this.schemas.delete(uri);
                }
                for (const schema of schemas) {
                    if (schema.content !== undefined) this.schemas.set(schema.uri, schema.content);
                }
                this.json.configure({ validate: true, schemas: schemas.map(({ uri, fileMatch }) => ({ uri, fileMatch })) });
            }
            let snapshot = this.documents.get(uri);
            let text = request.text;
            if (text === undefined) {
                if (!snapshot || snapshot.doc.languageId !== language || snapshot.doc.version !== base) {
                    return { error: 'Resend document.', code: 'ESYNC' };
                }
                if (changes) {
                    text = snapshot.doc.getText();
                    for (const { offset, length, text: insert } of changes) {
                        if (offset + length > text.length) return { error: 'Invalid document change.' };
                        text = text.slice(0, offset) + insert + text.slice(offset + length);
                        if (text.length > limit) return { error: 'Document too large.' };
                    }
                }
            }
            if (text !== undefined) {
                if (text.length > limit) return { error: 'Document too large.' };
                snapshot = { doc: TextDocument.create(uri, language, version, text) };
            }
            if (!snapshot || snapshot.doc.version !== version) return { error: 'Resend document.', code: 'ESYNC' };
            if (snapshot.doc.getText().length > limit) return { error: 'Document too large.' };
            this.documents.delete(uri);
            this.documents.set(uri, snapshot);
            if (text !== undefined) {
                let remaining = 8 * 1024 * 1024;
                let slots = 32;
                for (const [key, value] of [...this.documents].reverse()) {
                    remaining -= value.doc.getText().length;
                    if (remaining < 0 || --slots < 0) this.documents.delete(key);
                }
            }
            if (action === 'words') return { result: words(snapshot.doc.getText(), request.options?.languageId) };
            snapshot.parsed ??= this.parse(snapshot.doc);
            const result = await analyze(snapshot.parsed, request, this.json);
            return { result: result ?? null };
        } catch {
            return { error: 'Unable to analyze document.' };
        }
    }
}
