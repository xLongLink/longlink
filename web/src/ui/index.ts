/* SPDX-License-Identifier: MIT */

import { BrowserToolbar } from '@/ui/browser-toolbar.js';
import { Dialog } from '@/ui/dialog.js';
import { Dropdown } from '@/ui/dropdown.js';
import { Icon } from '@/ui/icon.js';
import { Tabs } from '@/ui/tabs.js';
import { Toolbar } from '@/ui/toolbar.js';
import { Tree } from '@/ui/tree.js';

export { BrowserToolbar, Dialog, Dropdown, Icon, Tabs, Toolbar, Tree };
export type { DropdownAction } from '@/ui/dropdown.js';
export type { Tab } from '@/ui/tabs.js';
export type { TreeItem } from '@/ui/tree.js';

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
