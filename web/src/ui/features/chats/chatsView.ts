import { $, append } from '@/vs/base/browser/dom.js';
import { toAction } from '@/vs/base/common/actions.js';
import { Codicon } from '@/vs/base/common/codicons.js';
import { ThemeIcon } from '@/vs/base/common/themables.js';
import { localize, localize2 } from '@/vs/nls.js';
import { IDialogService } from '@/vs/platform/dialogs/common/dialogs.js';
import { IInstantiationService, ServicesAccessor } from '@/vs/platform/instantiation/common/instantiation.js';
import { WorkbenchList } from '@/vs/platform/list/browser/listService.js';
import { IQuickInputService } from '@/vs/platform/quickinput/common/quickInput.js';
import { ViewPane } from '@/ui/workbench/parts/views/viewPane.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { ChatInput } from '@/ui/features/chats/chatEditor.js';
import { Chat, IChats, title } from '@/vs/workbench/contrib/chats/browser/chats.js';

export const viewId = 'vswork.chatList';
export const name = localize2('chats', 'Chats');
export const icon = Codicon.commentDiscussion;

export function openChat(accessor: ServicesAccessor, chat: Chat) {
    const editors = accessor.get(IEditorService);
    const input = editors.editors.find(e => e instanceof ChatInput && e.chat === chat)
        ?? accessor.get(IInstantiationService).createInstance(ChatInput, chat);
    return editors.openEditor(input, { pinned: true, revealIfOpened: true });
}

export class ChatsView extends ViewPane {
    private list?: WorkbenchList<Chat>;

    protected override renderBody(parent: HTMLElement): void {
        super.renderBody(parent);
        const { chats, editors, quickInput, dialogs } = this.instantiationService.invokeFunction(accessor => ({
            chats: accessor.get(IChats),
            editors: accessor.get(IEditorService),
            quickInput: accessor.get(IQuickInputService),
            dialogs: accessor.get(IDialogService)
        }));
        const list = this.list = this._register(this.instantiationService.createInstance(
            WorkbenchList<Chat>, 'Chats', parent,
            { getHeight: () => 24, getTemplateId: () => viewId },
            [{
                templateId: viewId,
                renderTemplate(row: HTMLElement) {
                    row.classList.add('vswork-chat-row');
                    append(row, $('span' + ThemeIcon.asCSSSelector(icon)));
                    return append(row, $('span.chat-name'));
                },
                renderElement(chat: Chat, _index: number, label: HTMLElement) {
                    label.textContent = label.title = title(chat);
                },
                disposeTemplate() {}
            }],
            {
                multipleSelectionSupport: false,
                openOnSingleClick: true,
                identityProvider: { getId: chat => chat.id },
                keyboardNavigationLabelProvider: { getKeyboardNavigationLabel: title },
                accessibilityProvider: { getWidgetAriaLabel: () => name.value, getAriaLabel: title }
            }
        ));
        const select = () => {
            const active = editors.activeEditor;
            const index = active instanceof ChatInput ? chats.items.indexOf(active.chat) : -1;
            list.setSelection(index < 0 ? [] : [index]);
            if (index >= 0) list.reveal(index);
        };
        const refresh = () => {
            list.splice(0, list.length, chats.items);
            select();
        };
        refresh();
        this._register(chats.onDidChange(refresh));
        void chats.ready.then(() => {
            if (this._store.isDisposed) return;
            refresh();
            if (chats.loadError) void dialogs.error(chats.loadError);
        });
        this._register(editors.onDidActiveEditorChange(select));
        this._register(list.onDidOpen(({ element }) => {
            if (element) void this.instantiationService.invokeFunction(openChat, element);
        }));
        this._register(list.onContextMenu(({ element: chat, anchor }) => {
            if (!chat) return;
            this.contextMenuService.showContextMenu({
                getAnchor: () => anchor,
                getActions: () => [
                    toAction({
                        id: 'vswork.renameChat', label: localize('rename', 'Rename Chat'),
                        run: async () => {
                            const value = await quickInput.input({ prompt: localize('title', 'Chat title'), value: title(chat) });
                            if (value?.trim()) {
                                await chats.rename(chat, value);
                                if (chat.error) await dialogs.error(chat.error);
                            }
                        }
                    }),
                    toAction({
                        id: 'vswork.deleteChat', label: localize('delete', 'Delete Chat'),
                        run: async () => {
                            const result = await dialogs.confirm({
                                message: localize('confirm', 'Delete “{0}” and its messages?', title(chat)),
                                primaryButton: localize('deleteButton', 'Delete')
                            });
                            if (result.confirmed) {
                                await chats.remove(chat);
                                if (chat.error) await dialogs.error(chat.error);
                            }
                        }
                    })
                ]
            });
        }));
    }

    protected override layoutBody(height: number, width: number): void {
        super.layoutBody(height, width);
        this.list?.layout(height, width);
    }

    override focus(): void { this.list?.domFocus(); }
}
