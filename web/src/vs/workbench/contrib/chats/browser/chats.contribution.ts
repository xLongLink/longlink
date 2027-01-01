import { ChatsView, icon, name, openChat, viewId } from '@/ui/features/chats/chatsView.js';
import { Codicon } from '@/vs/base/common/codicons.js';
import { localize, localize2 } from '@/vs/nls.js';
import { Action2, MenuId, registerAction2 } from '@/vs/platform/actions/common/actions.js';
import { ContextKeyExpr } from '@/vs/platform/contextkey/common/contextkey.js';
import { SyncDescriptor } from '@/vs/platform/instantiation/common/descriptors.js';
import { IInstantiationService, ServicesAccessor } from '@/vs/platform/instantiation/common/instantiation.js';
import { Registry } from '@/vs/platform/registry/common/platform.js';
import { EditorPaneDescriptor, IEditorPaneRegistry } from '@/vs/workbench/browser/editor.js';
import { ViewPaneContainer } from '@/ui/workbench/parts/views/viewPaneContainer.js';
import { EditorExtensions, IEditorFactoryRegistry } from '@/vs/workbench/common/editor.js';
import { Extensions, IViewContainersRegistry, IViewsRegistry, ViewContainerLocation } from '@/vs/workbench/common/views.js';
import { ChatEditor, ChatInput } from '@/ui/features/chats/chatEditor.js';
import { IChats } from '@/vs/workbench/contrib/chats/browser/chats.js';

const containerId = 'vswork.chats';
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
