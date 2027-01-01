/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import * as nls from '@vswork/core/nls.js';
import { EditorContextKeys } from '@vswork/editor/common/editorContextKeys.js';
import { Categories } from '@vswork/platform/action/common/actionCommonCategories.js';
import { Action2, MenuId } from '@vswork/platform/actions/common/actions.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';

import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import {
    IWebview,
    IWebviewService,
    KEYBINDING_CONTEXT_WEBVIEW_FIND_WIDGET_ENABLED,
    KEYBINDING_CONTEXT_WEBVIEW_FIND_WIDGET_FOCUSED,
    KEYBINDING_CONTEXT_WEBVIEW_FIND_WIDGET_VISIBLE
} from '@/vs/workbench/contrib/webview/browser/webview.js';
import { WebviewEditor } from '@/vs/workbench/contrib/webviewPanel/browser/webviewEditor.js';
import { WebviewInput } from '@/vs/workbench/contrib/webviewPanel/browser/webviewEditorInput.js';

const webviewActiveContextKeyExpr = ContextKeyExpr.and(
    ContextKeyExpr.equals('activeEditor', WebviewEditor.ID),
    EditorContextKeys.focus.toNegated() /* https://github.com/microsoft/vscode/issues/58668 */
)!;

export class ShowWebViewEditorFindWidgetAction extends Action2 {
    public static readonly ID = 'editor.action.webvieweditor.showFind';
    public static readonly LABEL = nls.localize('editor.action.webvieweditor.showFind', 'Show find');

    constructor() {
        super({
            id: ShowWebViewEditorFindWidgetAction.ID,
            title: ShowWebViewEditorFindWidgetAction.LABEL,
            keybinding: {
                when: ContextKeyExpr.and(webviewActiveContextKeyExpr, KEYBINDING_CONTEXT_WEBVIEW_FIND_WIDGET_ENABLED),
                primary: KeyMod.CtrlCmd | KeyCode.KeyF,
                weight: KeybindingWeight.EditorContrib
            }
        });
    }

    public run(accessor: ServicesAccessor): void {
        getActiveWebviewEditor(accessor)?.showFind();
    }
}

export class HideWebViewEditorFindCommand extends Action2 {
    public static readonly ID = 'editor.action.webvieweditor.hideFind';
    public static readonly LABEL = nls.localize('editor.action.webvieweditor.hideFind', 'Stop find');

    constructor() {
        super({
            id: HideWebViewEditorFindCommand.ID,
            title: HideWebViewEditorFindCommand.LABEL,
            keybinding: {
                when: ContextKeyExpr.and(webviewActiveContextKeyExpr, KEYBINDING_CONTEXT_WEBVIEW_FIND_WIDGET_VISIBLE),
                primary: KeyCode.Escape,
                weight: KeybindingWeight.EditorContrib
            }
        });
    }

    public run(accessor: ServicesAccessor): void {
        getActiveWebviewEditor(accessor)?.hideFind();
    }
}

export class WebViewEditorFindNextCommand extends Action2 {
    public static readonly ID = 'editor.action.webvieweditor.findNext';
    public static readonly LABEL = nls.localize('editor.action.webvieweditor.findNext', 'Find next');

    constructor() {
        super({
            id: WebViewEditorFindNextCommand.ID,
            title: WebViewEditorFindNextCommand.LABEL,
            keybinding: {
                when: ContextKeyExpr.and(webviewActiveContextKeyExpr, KEYBINDING_CONTEXT_WEBVIEW_FIND_WIDGET_FOCUSED),
                primary: KeyCode.Enter,
                weight: KeybindingWeight.EditorContrib
            }
        });
    }

    public run(accessor: ServicesAccessor): void {
        getActiveWebviewEditor(accessor)?.runFindAction(false);
    }
}

export class WebViewEditorFindPreviousCommand extends Action2 {
    public static readonly ID = 'editor.action.webvieweditor.findPrevious';
    public static readonly LABEL = nls.localize('editor.action.webvieweditor.findPrevious', 'Find previous');

    constructor() {
        super({
            id: WebViewEditorFindPreviousCommand.ID,
            title: WebViewEditorFindPreviousCommand.LABEL,
            keybinding: {
                when: ContextKeyExpr.and(webviewActiveContextKeyExpr, KEYBINDING_CONTEXT_WEBVIEW_FIND_WIDGET_FOCUSED),
                primary: KeyMod.Shift | KeyCode.Enter,
                weight: KeybindingWeight.EditorContrib
            }
        });
    }

    public run(accessor: ServicesAccessor): void {
        getActiveWebviewEditor(accessor)?.runFindAction(true);
    }
}

export class ReloadWebviewAction extends Action2 {
    static readonly ID = 'workbench.action.webview.reloadWebviewAction';
    static readonly LABEL = nls.localize2('refreshWebviewLabel', 'Reload Webviews');

    public constructor() {
        super({
            id: ReloadWebviewAction.ID,
            title: ReloadWebviewAction.LABEL,
            category: Categories.Developer,
            menu: [{ id: MenuId.CommandPalette }]
        });
    }

    public run(accessor: ServicesAccessor): Promise<void> {
        return asPromise(() => {
            const webviewService = accessor.get(IWebviewService);
            for (const webview of webviewService.webviews) {
                webview.reload();
            }
        });
    }
}

function getActiveWebviewEditor(accessor: ServicesAccessor): IWebview | undefined {
    const editorService = accessor.get(IEditorService);
    const activeEditor = editorService.activeEditor;
    return activeEditor instanceof WebviewInput ? activeEditor.webview : undefined;
}
