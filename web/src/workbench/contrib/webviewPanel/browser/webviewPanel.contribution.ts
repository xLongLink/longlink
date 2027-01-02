/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@/base/common/errors.js';
import { Disposable } from '@/base/common/lifecycle.js';
import { localize } from '@/nls.js';
import { registerAction2 } from '@/platform/actions/common/actions.js';
import { SyncDescriptor } from '@/platform/instantiation/common/descriptors.js';
import { InstantiationType, registerSingleton } from '@/platform/instantiation/common/extensions.js';
import { Registry } from '@/platform/registry/common/platform.js';

import { EditorPaneDescriptor, IEditorPaneRegistry } from '@/workbench/browser/editor.js';
import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@/workbench/common/contributions.js';
import { EditorExtensions, IEditorFactoryRegistry } from '@/workbench/common/editor.js';
import { EditorInput } from '@/workbench/common/editor/editorInput.js';
import { IEditorGroup, IEditorGroupsService } from '@/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService } from '@/workbench/services/editor/common/editorService.js';
import {
    HideWebViewEditorFindCommand,
    ReloadWebviewAction,
    ShowWebViewEditorFindWidgetAction,
    WebViewEditorFindNextCommand,
    WebViewEditorFindPreviousCommand
} from '@/workbench/contrib/webviewPanel/browser/webviewCommands.js';
import { WebviewEditor } from '@/ui/features/webviewPanel/webviewEditor.js';
import { WebviewInput } from '@/workbench/contrib/webviewPanel/browser/webviewEditorInput.js';
import { WebviewEditorInputSerializer } from '@/workbench/contrib/webviewPanel/browser/webviewEditorInputSerializer.js';
import { IWebviewWorkbenchService, WebviewEditorService } from '@/workbench/contrib/webviewPanel/browser/webviewWorkbenchService.js';

Registry.as<IEditorPaneRegistry>(EditorExtensions.EditorPane).registerEditorPane(
    EditorPaneDescriptor.create(WebviewEditor, WebviewEditor.ID, localize('webview.editor.label', 'webview editor')),
    [new SyncDescriptor(WebviewInput)]
);

class WebviewPanelContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.webviewPanel';

    constructor(
        @IEditorService editorService: IEditorService,
        @IEditorGroupsService
        private readonly editorGroupService: IEditorGroupsService
    ) {
        super();

        this._register(
            editorService.onWillOpenEditor((e) => {
                const group = editorGroupService.getGroup(e.groupId);
                if (group) {
                    this.onEditorOpening(e.editor, group);
                }
            })
        );
    }

    private onEditorOpening(editor: EditorInput, group: IEditorGroup): void {
        if (!(editor instanceof WebviewInput) || editor.typeId !== WebviewInput.typeId) {
            return;
        }

        if (group.contains(editor)) {
            return;
        }

        let previousGroup: IEditorGroup | undefined;
        const groups = this.editorGroupService.groups;
        for (const group of groups) {
            if (group.contains(editor)) {
                previousGroup = group;
                break;
            }
        }

        if (!previousGroup) {
            return;
        }

        previousGroup.closeEditor(editor)?.catch(onUnexpectedError);
    }
}

registerWorkbenchContribution2(WebviewPanelContribution.ID, WebviewPanelContribution, WorkbenchPhase.BlockStartup);

Registry.as<IEditorFactoryRegistry>(EditorExtensions.EditorFactory).registerEditorSerializer(
    WebviewEditorInputSerializer.ID,
    WebviewEditorInputSerializer
);

registerSingleton(IWebviewWorkbenchService, WebviewEditorService, InstantiationType.Delayed);

registerAction2(ShowWebViewEditorFindWidgetAction);
registerAction2(HideWebViewEditorFindCommand);
registerAction2(WebViewEditorFindNextCommand);
registerAction2(WebViewEditorFindPreviousCommand);
registerAction2(ReloadWebviewAction);
