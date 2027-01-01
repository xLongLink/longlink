/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getActiveElement } from '@vswork/core/browser/dom.js';
import * as nls from '@vswork/core/nls.js';
import { MultiCommand, RedoCommand, SelectAllCommand, UndoCommand } from '@vswork/editor/browser/editorExtensions.js';
import { CopyAction, CutAction, PasteAction } from '@vswork/editor/contrib/clipboard/browser/clipboard.js';
import { AccessibleViewRegistry } from '@vswork/platform/accessibility/browser/accessibleViewRegistry.js';
import { MenuId, MenuRegistry } from '@vswork/platform/actions/common/actions.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';

import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { WebviewInput } from '@/vs/workbench/contrib/webviewPanel/browser/webviewEditorInput.js';
import { IWebview, IWebviewService } from '@/vs/workbench/contrib/webview/browser/webview.js';
import { WebviewFindAccessibilityHelp } from '@/vs/workbench/contrib/webview/browser/webviewFindAccessibilityHelp.js';

const PRIORITY = 100;

function overrideCommandForWebview(command: MultiCommand | undefined, f: (webview: IWebview) => void) {
    command?.addImplementation(PRIORITY, 'webview', (accessor) => {
        const webviewService = accessor.get(IWebviewService);
        const webview = webviewService.activeWebview;
        if (webview?.isFocused) {
            f(webview);
            return true;
        }

        // When focused in a custom menu try to fallback to the active webview
        // This is needed for context menu actions and the menubar
        if (getActiveElement()?.classList.contains('action-menu-item')) {
            const editorService = accessor.get(IEditorService);
            if (editorService.activeEditor instanceof WebviewInput) {
                f(editorService.activeEditor.webview);
                return true;
            }
        }

        return false;
    });
}

overrideCommandForWebview(UndoCommand, (webview) => webview.undo());
overrideCommandForWebview(RedoCommand, (webview) => webview.redo());
overrideCommandForWebview(SelectAllCommand, (webview) => webview.selectAll());
overrideCommandForWebview(CopyAction, (webview) => webview.copy());
overrideCommandForWebview(PasteAction, (webview) => webview.paste());
overrideCommandForWebview(CutAction, (webview) => webview.cut());

export const PreventDefaultContextMenuItemsContextKeyName = 'preventDefaultContextMenuItems';

if (CutAction) {
    MenuRegistry.appendMenuItem(MenuId.WebviewContext, {
        command: { id: CutAction.id, title: nls.localize('cut', 'Cut') },
        group: '5_cutcopypaste',
        order: 1,
        when: ContextKeyExpr.not(PreventDefaultContextMenuItemsContextKeyName)
    });
}

if (CopyAction) {
    MenuRegistry.appendMenuItem(MenuId.WebviewContext, {
        command: { id: CopyAction.id, title: nls.localize('copy', 'Copy') },
        group: '5_cutcopypaste',
        order: 2,
        when: ContextKeyExpr.not(PreventDefaultContextMenuItemsContextKeyName)
    });
}

if (PasteAction) {
    MenuRegistry.appendMenuItem(MenuId.WebviewContext, {
        command: { id: PasteAction.id, title: nls.localize('paste', 'Paste') },
        group: '5_cutcopypaste',
        order: 3,
        when: ContextKeyExpr.not(PreventDefaultContextMenuItemsContextKeyName)
    });
}

// Register webview find accessibility help
AccessibleViewRegistry.register(new WebviewFindAccessibilityHelp());
