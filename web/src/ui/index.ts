/* SPDX-License-Identifier: MIT */
import '@/ui/styles.css';
import { type ComponentProps, tick } from 'svelte';

import BrowserToolbarComponent from '@/ui/BrowserToolbar.svelte';
import DialogComponent from '@/ui/Dialog.svelte';
import DropdownComponent from '@/ui/Dropdown.svelte';
import IconComponent from '@/ui/Icon.svelte';
import TabsComponent from '@/ui/Tabs.svelte';
import ToolbarComponent from '@/ui/Toolbar.svelte';
import TreeComponent from '@/ui/Tree.svelte';
import type { BrowserHistory } from '@/workbench/contrib/browserView/common/simpleBrowser.js';
export interface BrowserControls {
    history?: Pick<BrowserHistory, 'current' | 'canGoBack' | 'canGoForward'>;
    navigate(target?: URL | -1 | 1): void;
    openExternal(url: URL): void;
}
export interface DropdownAction {
    label: string;
    disabled?: boolean;
    run(): void;
}
export interface Tab {
    label: string;
    content: Node | string;
}
export interface TreeItem {
    id: string;
    label: string;
    children?: readonly TreeItem[];
}
export class Icon extends IconComponent.element! {}
export interface Icon extends ComponentProps<typeof IconComponent> {}
customElements.define('x-icon', Icon);
export class Toolbar extends ToolbarComponent.element! {}
customElements.define('x-toolbar', Toolbar);
export class Dialog extends DialogComponent.element! {
    async showModal() {
        await tick();
        if (!this.isConnected) return;
        const dialog = this.querySelector('dialog')!;
        dialog.returnValue = '';
        dialog.showModal();
    }
}
export interface Dialog extends ComponentProps<typeof DialogComponent> {}
customElements.define('x-dialog', Dialog);
export class Dropdown extends DropdownComponent.element! {}
export interface Dropdown extends ComponentProps<typeof DropdownComponent> {}
customElements.define('x-dropdown', Dropdown);
export class Tabs extends TabsComponent.element! {}
export interface Tabs extends ComponentProps<typeof TabsComponent> {}
customElements.define('x-tabs', Tabs);
export class Tree extends TreeComponent.element! {}
export interface Tree extends ComponentProps<typeof TreeComponent> {}
customElements.define('x-tree', Tree);
export class BrowserToolbar extends BrowserToolbarComponent.element! {
    override async focus() {
        await tick();
        const address = this.querySelector('input');
        address?.focus();
        address?.select();
    }
}
export interface BrowserToolbar extends ComponentProps<typeof BrowserToolbarComponent> {}
customElements.define('x-browser-toolbar', BrowserToolbar);
declare global {
    interface HTMLElementTagNameMap {
        'x-browser-toolbar': BrowserToolbar;
        'x-dialog': Dialog;
        'x-dropdown': Dropdown;
        'x-icon': Icon;
        'x-tabs': Tabs;
        'x-toolbar': Toolbar;
        'x-tree': Tree;
    }
}
