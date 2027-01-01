import { $, append } from '@vswork/core/browser/dom.js';
import { toAction } from '@vswork/core/common/actions.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { Action2, MenuId, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { IInstantiationService, ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { WorkbenchList } from '@vswork/platform/list/browser/listService.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { EditorPaneDescriptor, IEditorPaneRegistry } from '@/vs/workbench/browser/editor.js';
import { ViewPane } from '@/vs/workbench/browser/parts/views/viewPane.js';
import { ViewPaneContainer } from '@/vs/workbench/browser/parts/views/viewPaneContainer.js';
import { EditorExtensions, IEditorFactoryRegistry } from '@/vs/workbench/common/editor.js';
import { Extensions, IViewContainersRegistry, IViewsRegistry, ViewContainerLocation } from '@/vs/workbench/common/views.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { ChatEditor, ChatInput } from '@/vs/workbench/contrib/chats/browser/chatEditor.js';
import { Chat, IChats, title } from '@/vs/workbench/contrib/chats/browser/chats.js';

const containerId = 'vswork.chats';
const viewId = 'vswork.chatList';
const name = localize2('chats', 'Chats');
const icon = Codicon.commentDiscussion;

function openChat(accessor: ServicesAccessor, chat: Chat) {
    const editors = accessor.get(IEditorService);
    const input = editors.editors.find(e => e instanceof ChatInput && e.chat === chat)
        ?? accessor.get(IInstantiationService).createInstance(ChatInput, chat);
    return editors.openEditor(input, { pinned: true, revealIfOpened: true });
}

class ChatsView extends ViewPane {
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

const container = Registry.as<IViewContainersRegistry>(Extensions.ViewContainersRegistry).registerViewContainer({
    id: containerId, title: name, icon, order: -1,
    ctorDescriptor: new SyncDescriptor(ViewPaneContainer, [containerId, { mergeViewWithContainerWhenSingleView: true }])
}, ViewContainerLocation.Sidebar);

Registry.as<IViewsRegistry>(Extensions.ViewsRegistry).registerViews([{
    id: viewId, name, containerIcon: icon, ctorDescriptor: new SyncDescriptor(ChatsView)
}], container);

registerAction2(class extends Action2 {
    constructor() {
        super({
            id: 'vswork.newChat', title: localize2('newChat', 'New Chat'), icon: Codicon.add, f1: true,
            menu: { id: MenuId.ViewTitle, when: ContextKeyExpr.equals('view', viewId), group: 'navigation' }
        });
    }
    run(accessor: ServicesAccessor) {
        return openChat(accessor, accessor.get(IChats).create());
    }
});

Registry.as<IEditorPaneRegistry>(EditorExtensions.EditorPane).registerEditorPane(
    EditorPaneDescriptor.create(ChatEditor, ChatEditor.ID, localize('chat', 'Chat')), [new SyncDescriptor(ChatInput)]
);
Registry.as<IEditorFactoryRegistry>(EditorExtensions.EditorFactory).registerEditorSerializer(ChatInput.ID, class {
    canSerialize() { return true; }
    serialize(input: ChatInput) { return input.chat.id; }
    deserialize(service: IInstantiationService, id: string) {
        const chat = service.invokeFunction(accessor => accessor.get(IChats).items.find(item => item.id === id));
        return chat && service.createInstance(ChatInput, chat);
    }
});
