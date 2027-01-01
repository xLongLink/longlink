/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { localize } from '@vswork/core/nls.js';
import { registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { EditorPaneDescriptor, IEditorPaneRegistry } from '@/vs/workbench/browser/editor.js';
import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@/vs/workbench/common/contributions.js';
import { EditorExtensions, IEditorFactoryRegistry } from '@/vs/workbench/common/editor.js';
import { EditorInput } from '@/vs/workbench/common/editor/editorInput.js';
import { IEditorGroup, IEditorGroupsService } from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import {
    HideWebViewEditorFindCommand,
    ReloadWebviewAction,
    ShowWebViewEditorFindWidgetAction,
    WebViewEditorFindNextCommand,
    WebViewEditorFindPreviousCommand
} from '@/vs/workbench/contrib/webviewPanel/browser/webviewCommands.js';
import { WebviewEditor } from '@/vs/workbench/contrib/webviewPanel/browser/webviewEditor.js';
import { WebviewInput } from '@/vs/workbench/contrib/webviewPanel/browser/webviewEditorInput.js';
import { WebviewEditorInputSerializer } from '@/vs/workbench/contrib/webviewPanel/browser/webviewEditorInputSerializer.js';
import { IWebviewWorkbenchService, WebviewEditorService } from '@/vs/workbench/contrib/webviewPanel/browser/webviewWorkbenchService.js';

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
