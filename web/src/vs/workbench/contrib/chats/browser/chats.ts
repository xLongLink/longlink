import { Emitter } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import { localize } from '@vswork/core/nls.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';
import type { ChatRequest, WorkspaceChat } from '../../../../../protocol.js';
import type { IWorkbenchConstructionOptions } from '../../../browser/web.api.js';
import { IBrowserWorkbenchEnvironmentService } from '../../../services/environment/browser/environmentService.js';

export interface Chat {
    id: string;
    title: string;
    messages: WorkspaceChat['messages'];
    localHistory?: WorkspaceChat['messages'];
    draft: string;
    revision?: number;
    branch?: string;
    pending?: boolean;
    error?: string;
}

function isChat(value: unknown): value is Chat {
    return !!value && typeof value === 'object' &&
        'id' in value && typeof value.id === 'string' &&
        'title' in value && typeof value.title === 'string' &&
        'draft' in value && typeof value.draft === 'string' &&
        (!('revision' in value) || typeof value.revision === 'number') &&
        'messages' in value && Array.isArray(value.messages) && value.messages.every(m => typeof m === 'string');
}

export function title(chat: Chat): string {
    const first = chat.messages[0];
    return chat.title || (typeof first === 'string' && first.split('\n')[0].slice(0, 80)) || localize('newChat', 'New Chat');
}

const key = 'vswork.chats';
export const IChats = createDecorator<Chats>(key);

export class Chats extends Disposable {
    declare readonly _serviceBrand: undefined;
    private readonly changed = this._register(new Emitter<Chat>());
    readonly onDidChange = this.changed.event;
    private readonly draftChanged = this._register(new Emitter<Chat>());
    readonly onDidChangeDraft = this.draftChanged.event;
    readonly items: Chat[];
    private readonly server: IWorkbenchConstructionOptions['workspaceChats'];
    readonly ready: Promise<void>;
    loadError?: string;

    constructor(
        @IStorageService private readonly storage: IStorageService,
        @IBrowserWorkbenchEnvironmentService environment: Pick<IBrowserWorkbenchEnvironmentService, 'options' | '_serviceBrand'>
    ) {
        super();
        this.server = environment.options?.workspaceChats;
        const saved: unknown = storage.getObject(key, StorageScope.WORKSPACE);
        this.items = Array.isArray(saved) ? saved.filter(isChat) : [];
        this.ready = this.restore();
        this._register(storage.onWillSaveState(() => this.save()));
    }

    private async restore() {
        if (!this.server) return;
        try {
            const cached = new Map(this.items.map(chat => [chat.id, chat]));
            const records = await this.server.request();
            for (const record of records) {
                const chat = cached.get(record.id);
                if (chat) {
                    cached.delete(record.id);
                    if (!chat.pending && record.revision >= (chat.revision ?? 0)) {
                        this.applyRecord(chat, record);
                        this.changed.fire(chat);
                    }
                } else this.items.push({ ...record, draft: '', localHistory: [] });
            }
            for (const chat of cached.values()) {
                if (chat.revision && !chat.pending) {
                    if (chat.messages.length) chat.revision = undefined;
                    else if (chat.draft) chat.revision = 0;
                    else this.forget(chat);
                }
            }
            this.save();
        } catch {
            this.loadError = localize('loadChatError', 'Could not load workspace chats. Reopen the project to retry.');
        }
    }

    private applyRecord(chat: Chat, record: WorkspaceChat) {
        // Only the new prompt is sent when a browser-local conversation joins a workspace.
        chat.localHistory ??= chat.messages;
        Object.assign(chat, record);
        if (chat.localHistory.length) chat.messages = [...chat.localHistory, ...record.messages];
    }

    get connected() {
        return this.server?.agent === true;
    }

    create(): Chat {
        const chat = { id: generateUuid(), title: '', messages: [], draft: '', revision: this.server ? 0 : undefined };
        this.items.unshift(chat);
        this.save(chat);
        return chat;
    }

    edit(chat: Chat, draft: string): void {
        chat.draft = draft;
        this.draftChanged.fire(chat);
    }

    async send(chat: Chat, agent = this.connected) {
        const text = chat.draft.trim();
        const index = this.items.indexOf(chat);
        if (!text || index < 0 || chat.pending) return;
        if (agent || chat.revision !== undefined) return this.change(chat, agent ? 'agent' : 'send', text);
        chat.messages.push(text);
        chat.draft = '';
        this.items.splice(index, 1);
        this.items.unshift(chat);
        this.save(chat);
    }

    async rename(chat: Chat, name: string) {
        if (chat.revision !== undefined) return this.change(chat, 'rename', name);
        chat.title = name.trim();
        this.save(chat);
    }

    async remove(chat: Chat) {
        if (chat.revision) return this.change(chat, 'delete', '');
        if (!chat.pending) this.forget(chat);
    }

    private forget(chat: Chat) {
        const index = this.items.indexOf(chat);
        if (index < 0) return;
        this.items.splice(index, 1);
        this.save(chat);
    }

    private async change(chat: Chat, action: ChatRequest['action'], text: string) {
        if (chat.pending) return;
        if (!this.server) {
            chat.error = localize('serverMissing', 'Workspace chat is unavailable on this server.');
            this.changed.fire(chat);
            return;
        }
        const draft = chat.draft;
        chat.pending = true;
        chat.error = undefined;
        this.changed.fire(chat);
        try {
            const [record] = await this.server.request({ id: chat.id, revision: chat.revision ?? 0, action, text });
            if (action === 'delete') {
                this.items.splice(this.items.indexOf(chat), 1);
                return;
            }
            if (!record || record.id !== chat.id) throw new Error('Missing chat.');
            this.applyRecord(chat, record);
            if (action !== 'rename') {
                if (chat.draft === draft) chat.draft = '';
                this.items.splice(this.items.indexOf(chat), 1);
                this.items.unshift(chat);
            }
        } catch (error) {
            chat.error = error instanceof Error ? error.message : localize('saveChatError', 'Could not save chat.');
        } finally {
            chat.pending = false;
            this.save(chat);
        }
    }

    private save(chat?: Chat): void {
        const saved = this.items.map(({ id, draft, revision, title, messages, localHistory }) =>
            revision === undefined ? { id, draft, title, messages }
                : { id, draft, revision, title: '', messages: localHistory ?? [] });
        this.storage.store(key, saved, StorageScope.WORKSPACE, StorageTarget.MACHINE);
        if (chat) this.changed.fire(chat);
    }
}

registerSingleton(IChats, Chats, InstantiationType.Delayed);
