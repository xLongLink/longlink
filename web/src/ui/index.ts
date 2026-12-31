/* SPDX-License-Identifier: MIT */

import { BrowserToolbar } from './browser-toolbar.js';
import { Dialog } from './dialog.js';
import { Dropdown } from './dropdown.js';
import { Icon } from './icon.js';
import { Tabs } from './tabs.js';
import { Toolbar } from './toolbar.js';
import { Tree } from './tree.js';

export { BrowserToolbar, Dialog, Dropdown, Icon, Tabs, Toolbar, Tree };
export type { DropdownAction } from './dropdown.js';
export type { Tab } from './tabs.js';
export type { TreeItem } from './tree.js';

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
