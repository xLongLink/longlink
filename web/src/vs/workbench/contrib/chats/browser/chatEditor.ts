import '@/vs/workbench/contrib/chats/browser/chat.css';
import { $, append } from '@vswork/core/browser/dom.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { MutableDisposable } from '@vswork/core/common/lifecycle.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { localize } from '@vswork/core/nls.js';
import { IEditorOptions } from '@vswork/platform/editor/common/editor.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import { EditorPane } from '@/vs/workbench/browser/parts/editor/editorPane.js';
import { IEditorOpenContext } from '@/vs/workbench/common/editor.js';
import { EditorInput } from '@/vs/workbench/common/editor/editorInput.js';
import { IEditorGroup } from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import { Chat, Chats, IChats, title } from '@/vs/workbench/contrib/chats/browser/chats.js';

export class ChatInput extends EditorInput {
    static readonly ID = 'vswork.chatInput';
    readonly resource = undefined;

    constructor(readonly chat: Chat, @IChats chats: Chats) {
        super();
        this._register(chats.onDidChange(item => {
            if (item !== chat) return;
            if (chats.items.includes(chat)) this._onDidChangeLabel.fire();
            else this.dispose();
        }));
    }

    override get typeId() { return ChatInput.ID; }
    override getName() { return title(this.chat); }
    override getIcon() { return Codicon.commentDiscussion; }
    override matches(other: unknown) { return other instanceof ChatInput && other.chat === this.chat; }
}

export class ChatEditor extends EditorPane {
    static readonly ID = 'vswork.chatEditor';
    private readonly listener = this._register(new MutableDisposable());
    private readonly history = $('.chat-history', { role: 'log', tabindex: '0' });
    private readonly status = $('.chat-status', { role: 'status' });
    private readonly note = $<HTMLButtonElement>('button.save-note', {
        title: localize('saveNoteHint', 'Save without sending to OpenCode')
    });
    private readonly draft = $<HTMLTextAreaElement>('textarea', {
        placeholder: localize('message', 'Write a message…'),
        'aria-label': localize('chatMessage', 'Chat message'),
        rows: 3
    });
    private readonly send = $<HTMLButtonElement>('button' + ThemeIcon.asCSSSelector(Codicon.arrowUp), {
        'aria-label': localize('send', 'Send message')
    });

    constructor(
        group: IEditorGroup,
        @ITelemetryService telemetry: ITelemetryService,
        @IThemeService theme: IThemeService,
        @IStorageService storage: IStorageService,
        @IChats private readonly chats: Chats
    ) {
        super(ChatEditor.ID, group, telemetry, theme, storage);
    }

    protected override createEditor(parent: HTMLElement): void {
        const root = append(parent, $('.vswork-chat'));
        root.append(this.history);
        const composer = append(root, $('.chat-composer'));
        this.note.textContent = localize('note', 'Save note');
        this.note.hidden = !this.chats.connected;
        if (this.chats.connected) {
            this.draft.placeholder = localize('ask', 'Ask OpenCode…');
            this.send.setAttribute('aria-label', localize('askLabel', 'Send to OpenCode'));
        }
        this.send.title = this.chats.connected ? localize('askHint', 'Send to OpenCode (Enter)')
            : localize('sendHint', 'Send (Enter) · New line (Shift+Enter)');
        composer.append(this.draft, this.note, this.send);
        root.append(this.status);
        this.note.onclick = () => {
            if (this.input instanceof ChatInput) void this.chats.send(this.input.chat, false);
            this.focus();
        };
        this.draft.oninput = () => {
            if (this.input instanceof ChatInput) this.chats.edit(this.input.chat, this.draft.value);
        };
        this._register(this.chats.onDidChangeDraft(chat => {
            if (this.input instanceof ChatInput && this.input.chat === chat) this.updateDraft(chat);
        }));
        this.draft.onkeydown = event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
                event.preventDefault();
                this.send.click();
            }
        };
        this.send.onclick = () => {
            if (this.input instanceof ChatInput) void this.chats.send(this.input.chat);
            this.focus();
        };
    }

    private updateDraft(chat: Chat): void {
        if (this.draft.value !== chat.draft) this.draft.value = chat.draft;
        this.note.disabled = this.send.disabled = !!chat.pending || !chat.draft.trim();
    }

    override async setInput(input: ChatInput, options: IEditorOptions | undefined, context: IEditorOpenContext, token: CancellationToken) {
        await super.setInput(input, options, context, token);
        if (token.isCancellationRequested) return;
        const { chat } = input;
        const render = () => {
            this.history.replaceChildren();
            for (const message of chat.messages) {
                if (typeof message === 'string') append(this.history, $('.chat-message')).textContent = message;
                else append(this.history, $('.chat-message.answer')).textContent = message.answer;
            }
            this.status.textContent = chat.error || (chat.pending ? localize('pending', 'Waiting for the server…')
                : this.chats.connected ? chat.branch ? `OpenCode · ${chat.branch}`
                    : localize('connected', 'OpenCode connected. New prompts and replies are shared with this workspace.')
                : chat.revision === undefined ? localize('local', 'Saved locally. OpenCode is not connected.')
                : chat.branch || localize('server', 'Messages are shared with this workspace. Drafts stay local.'));
            this.history.scrollTop = this.history.scrollHeight;
            this.updateDraft(chat);
        };
        render();
        this.listener.value = this.chats.onDidChange(item => {
            if (item === chat) render();
        });
    }

    override clearInput(): void {
        this.listener.clear();
        super.clearInput();
    }

    override focus(): void { this.draft.focus(); }
    override layout(): void {}
}
