/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { IContextMenuDelegate, IContextMenuProvider } from '../../../../../src/vs/base/browser/contextmenu.js';
import { $ } from '../../../../../src/vs/base/browser/dom.js';
import {
    CONTEXT_VIEW_MENU_MOTION_CLASS,
    contextViewMenuCloseAnimation,
    IContextViewCloseAnimation
} from '../../../../../src/vs/base/browser/ui/contextview/contextview.js';
import { DropdownMenu } from '../../../../../src/vs/base/browser/ui/dropdown/dropdown.js';
import { toDisposable } from '../../../../../src/vs/base/common/lifecycle.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../common/utils.js';

suite('DropdownMenu', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    test('applies menu motion by default and preserves overrides', () => {
        const delegates: IContextMenuDelegate[] = [];
        const contextMenuProvider: IContextMenuProvider = { showContextMenu: (delegate) => delegates.push(delegate) };
        const customCloseAnimation: IContextViewCloseAnimation = { className: 'custom-closing', duration: 42 };

        const defaultContainer = $('.default');
        disposables.add(toDisposable(() => defaultContainer.remove()));
        disposables
            .add(new DropdownMenu(defaultContainer, { contextMenuProvider, actions: [], menuClassName: 'custom-menu' }))
            .show();

        const overriddenContainer = $('.overridden');
        disposables.add(toDisposable(() => overriddenContainer.remove()));
        disposables
            .add(
                new DropdownMenu(overriddenContainer, {
                    contextMenuProvider,
                    actions: [],
                    menuClassName: CONTEXT_VIEW_MENU_MOTION_CLASS,
                    closeAnimation: customCloseAnimation
                })
            )
            .show();

        assert.deepStrictEqual(
            delegates.map((delegate) => ({
                menuClassName: delegate.getMenuClassName?.(),
                closeAnimation: delegate.closeAnimation
            })),
            [
                {
                    menuClassName: `custom-menu ${CONTEXT_VIEW_MENU_MOTION_CLASS}`,
                    closeAnimation: contextViewMenuCloseAnimation
                },
                { menuClassName: CONTEXT_VIEW_MENU_MOTION_CLASS, closeAnimation: customCloseAnimation }
            ]
        );
    });
});
