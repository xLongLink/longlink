import { CancellationToken } from '@/base/common/cancellation.js';
import { CancellationError } from '@/base/common/errors.js';
import { Iterable } from '@/base/common/iterator.js';
import { DisposableStore, toDisposable } from '@/base/common/lifecycle.js';
import { isRecord, lsp } from '@/base/common/webLanguages.js';
import { ITextModel } from '@/editor/common/model.js';
import { workspaceResource } from '@/editor/common/services/editorWorker.js';
import { IJSONContributionRegistry, normalizeId } from '@/platform/jsonschemas/common/jsonContributionRegistry.js';
import type { LanguageRequest } from '@/protocol.js';
import type { IWorkbenchConstructionOptions } from '@/workbench/browser/web.api.js';
import { languages } from '@/workbench/contrib/webLanguages/browser/documents.js';

type Connect = NonNullable<IWorkbenchConstructionOptions['workspaceLanguages']>;
type Query = Pick<LanguageRequest, 'action' | 'position' | 'range' | 'options' | 'color' | 'folder' | 'name'>;
const maxLength = 4194304;
const maxWordLength = 16 * 1024 * 1024;

export function documents(connect: Connect, schemas: IJSONContributionRegistry) {
    const states = new Map<ITextModel, {
        language: LanguageRequest['language'];
        socket?: ReturnType<Connect>;
        base?: number;
        words?: string[];
        changes: NonNullable<LanguageRequest['changes']>;
    }>();
    let configured: ReturnType<Connect> | undefined;
    const changed = new Set<string>();
    let associationsChanged = false;

    function watch(model: ITextModel, store: DisposableStore) {
        const id = model.getLanguageId();
        const language = languages.includes(id) ? id as LanguageRequest['language'] : 'plaintext';
        const uri = model.uri.toString();
        states.set(model, { language, changes: [] });
        store.add(model.onDidChangeContent(event => {
            const state = states.get(model);
            if (!state) return;
            state.words = undefined;
            if (!state.base) return;
            if (event.isFlush || event.isEolChange || state.changes.length + event.changes.length > 128) {
                state.base = undefined;
                state.changes = [];
                return;
            }
            for (const change of event.changes) {
                state.changes.push({ offset: change.rangeOffset, length: change.rangeLength, text: change.text });
            }
        }));
        store.add(toDisposable(() => {
            const state = states.get(model);
            states.delete(model);
            void state?.socket?.send({ op: 'language', action: 'close', language, uri, version: state.base ?? 1 }).catch(() => {});
        }));
    }

    function unchanged(model: ITextModel) {
        const state = states.get(model);
        const version = model.getVersionId();
        return () => states.get(model) === state && !model.isDisposed() && model.getVersionId() === version;
    }

    async function query(model: ITextModel, params: Query, token?: CancellationToken): Promise<unknown> {
        const state = states.get(model);
        const limit = params.action === 'words' ? maxWordLength : maxLength;
        if (!state || model.getValueLength() > limit || token?.isCancellationRequested) throw new CancellationError();
        const socket = connect();
        const { language } = state;
        const version = model.getVersionId();
        const request: LanguageRequest = { op: 'language', uri: model.uri.toString(), version, language, ...params };
        if (state.socket !== socket || state.base === undefined) request.text = model.getValue();
        else {
            request.base = state.base;
            if (state.changes.length) request.changes = state.changes;
        }
        if (params.action !== 'words' && (language === 'json' || language === 'jsonc') && (configured !== socket || changed.size || associationsChanged)) {
            const associations = schemas.getSchemaAssociations();
            request.schemas = Object.keys(schemas.getSchemaContributions().schemas).map(uri => ({
                uri, fileMatch: associations[uri] ?? [],
                content: configured !== socket || changed.has(uri) ? schemas.getSchemaContent(uri) : undefined
            }));
            configured = socket;
            changed.clear();
            associationsChanged = false;
        }
        if (state.socket !== socket) state.words = undefined;
        state.socket = socket;
        state.base = version;
        state.changes = [];
        const valid = unchanged(model);
        const current = () => !token?.isCancellationRequested && valid() && connect() === socket;
        try {
            const reply = await socket.send(request);
            if (!current()) throw new CancellationError();
            if (!('result' in reply)) throw new Error('Invalid language response.');
            return reply.result;
        } catch (error) {
            if (error instanceof CancellationError) throw error;
            if (request.schemas && configured === socket) configured = undefined;
            if (state.socket === socket && state.base === version) {
                state.base = undefined;
                if (request.text === undefined && isRecord(error) && error.code === 'ESYNC') {
                    if (!current()) throw new CancellationError();
                    return query(model, params, token);
                }
            }
            throw error;
        }
    }

    async function list<T>(model: ITextModel, params: Query, valid: (item: unknown) => item is T, token?: CancellationToken): Promise<T[]> {
        const result = await query(model, params, token);
        if (result === null) return [];
        if (!Array.isArray(result) || !result.every(valid)) throw new Error('Invalid language results.');
        return result;
    }

    return {
        watch, query, list,
        async words(model: ITextModel, mode: string, leading: string | undefined, token: CancellationToken) {
            if (!states.has(model) || !workspaceResource(model.uri) || mode === 'off' || token.isCancellationRequested) return;
            const socket = connect();
            const words = new Set<string>();
            const active = unchanged(model);
            const current = () => !token.isCancellationRequested && active() && connect() === socket;
            const sources: (() => boolean)[] = [];
            const others = mode === 'currentDocument' ? [] : Iterable.filter(states.keys(), candidate =>
                candidate !== model && workspaceResource(candidate.uri) &&
                (mode === 'allDocuments' || candidate.getLanguageId() === model.getLanguageId()));
            outer: for (const candidate of Iterable.concat(model, others)) {
                const state = states.get(candidate);
                if (!state || candidate.getValueLength() > maxWordLength) continue;
                const valid = unchanged(candidate);
                sources.push(valid);
                if (state.socket !== socket || !state.words) {
                    const result = await list(candidate, {
                        action: 'words', options: { languageId: candidate.getLanguageId() }
                    }, value => typeof value === 'string', token);
                    if (!current() || !valid()) return;
                    state.words = result;
                }
                for (const word of state.words) {
                    if (word !== leading) words.add(word);
                    if (words.size === 10000) break outer;
                }
            }
            return current() && sources.every(check => check()) ? words : undefined;
        },
        resetSchemas(uri?: string) {
            if (uri === undefined) associationsChanged = true;
            else changed.add(normalizeId(uri));
        }
    };
}

export function isCompletion(item: unknown): item is lsp.CompletionItem {
    return isRecord(item) && typeof item.label === 'string'
        && (item.insertText === undefined || typeof item.insertText === 'string')
        && (item.documentation === undefined || typeof item.documentation === 'string' || lsp.MarkupContent.is(item.documentation))
        && (item.textEdit === undefined || lsp.TextEdit.is(item.textEdit) ||
            isRecord(item.textEdit) && typeof item.textEdit.newText === 'string' &&
            lsp.Range.is(item.textEdit.insert) && lsp.Range.is(item.textEdit.replace))
        && (item.additionalTextEdits === undefined || Array.isArray(item.additionalTextEdits) && item.additionalTextEdits.every(lsp.TextEdit.is));
}
