import { CancellationError } from '@vswork/core/common/errors.js';
import { DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';
import { isRecord, lsp } from '@vswork/core/common/webLanguages.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { IJSONContributionRegistry, normalizeId } from '@vswork/platform/jsonschemas/common/jsonContributionRegistry.js';
import type { LanguageRequest } from '../../../../../protocol.js';
import type { IWorkbenchConstructionOptions } from '../../../browser/web.api.js';

type Connect = NonNullable<IWorkbenchConstructionOptions['workspaceLanguages']>;
type Query = Pick<LanguageRequest, 'action' | 'position' | 'range' | 'options' | 'color' | 'folder' | 'name'>;

export function documents(connect: Connect, schemas: IJSONContributionRegistry) {
    const states = new WeakMap<ITextModel, {
        socket?: ReturnType<Connect>;
        base?: number;
        changes: NonNullable<LanguageRequest['changes']>;
    }>();
    let configured: ReturnType<Connect> | undefined;
    const changed = new Set<string>();
    let associationsChanged = false;

    function watch(model: ITextModel, store: DisposableStore) {
        const language = model.getLanguageId() as LanguageRequest['language'];
        const uri = model.uri.toString();
        states.set(model, { changes: [] });
        store.add(model.onDidChangeContent(event => {
            const state = states.get(model);
            if (!state?.base) return;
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

    async function query(model: ITextModel, params: Query): Promise<unknown> {
        const state = states.get(model);
        if (!state || model.getValueLength() > 4194304) throw new CancellationError();
        const socket = connect();
        const language = model.getLanguageId() as LanguageRequest['language'];
        const version = model.getVersionId();
        const request: LanguageRequest = { op: 'language', uri: model.uri.toString(), version, language, ...params };
        if (state.socket !== socket || state.base === undefined) request.text = model.getValue();
        else {
            request.base = state.base;
            if (state.changes.length) request.changes = state.changes;
        }
        if ((language === 'json' || language === 'jsonc') && (configured !== socket || changed.size || associationsChanged)) {
            const associations = schemas.getSchemaAssociations();
            request.schemas = Object.keys(schemas.getSchemaContributions().schemas).map(uri => ({
                uri, fileMatch: associations[uri] ?? [],
                content: configured !== socket || changed.has(uri) ? schemas.getSchemaContent(uri) : undefined
            }));
            configured = socket;
            changed.clear();
            associationsChanged = false;
        }
        state.socket = socket;
        state.base = version;
        state.changes = [];
        const current = () => states.get(model) === state && !model.isDisposed() && model.getVersionId() === version && connect() === socket;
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
                    return query(model, params);
                }
            }
            throw error;
        }
    }

    async function list<T>(model: ITextModel, params: Query, valid: (item: unknown) => item is T): Promise<T[]> {
        const result = await query(model, params);
        if (result === null) return [];
        if (!Array.isArray(result) || !result.every(valid)) throw new Error('Invalid language results.');
        return result;
    }

    return {
        watch, query, list,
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
