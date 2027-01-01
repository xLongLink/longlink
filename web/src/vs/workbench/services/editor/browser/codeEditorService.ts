/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { isEqual } from '@vswork/core/common/resources.js';
import {
    getCodeEditor,
    ICodeEditor,
    isCodeEditor,
    isCompositeEditor,
    isDiffEditor
} from '@vswork/editor/browser/editorBrowser.js';
import { AbstractCodeEditorService } from '@vswork/editor/browser/services/abstractCodeEditorService.js';
import { ICodeEditorService } from '@vswork/editor/browser/services/codeEditorService.js';
import { ScrollType } from '@vswork/editor/common/editorCommon.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IResourceEditorInput } from '@vswork/platform/editor/common/editor.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';

import { IWorkbenchEditorConfiguration } from '@/vs/workbench/common/editor.js';
import { applyTextEditorOptions } from '@/vs/workbench/common/editor/editorOptions.js';
import { ACTIVE_GROUP, IEditorService, MODAL_GROUP, SIDE_GROUP } from '@/vs/workbench/services/editor/common/editorService.js';

export class CodeEditorService extends AbstractCodeEditorService {
    constructor(
        @IEditorService private readonly editorService: IEditorService,
        @IThemeService themeService: IThemeService,
        @IConfigurationService
        private readonly configurationService: IConfigurationService
    ) {
        super(themeService);

        this._register(this.registerCodeEditorOpenHandler(this.doOpenCodeEditor.bind(this)));
        this._register(this.registerCodeEditorOpenHandler(this.doOpenCodeEditorFromDiff.bind(this)));
    }

    getActiveCodeEditor(): ICodeEditor | null {
        const activeTextEditorControl = this.editorService.activeTextEditorControl;
        if (isCodeEditor(activeTextEditorControl)) {
            return activeTextEditorControl;
        }

        if (isDiffEditor(activeTextEditorControl)) {
            return activeTextEditorControl.getModifiedEditor();
        }

        const activeControl = this.editorService.activeEditorPane?.getControl();
        if (isCompositeEditor(activeControl) && isCodeEditor(activeControl.activeCodeEditor)) {
            return activeControl.activeCodeEditor;
        }

        return null;
    }

    private doOpenCodeEditorFromDiff(
        input: IResourceEditorInput,
        source: ICodeEditor | null,
        sideBySide?: boolean,
        modal?: boolean
    ): Promise<ICodeEditor | null> {
        return asPromise(() => {
            // Special case: If the active editor is a diff editor and the request to open originates and
            // targets the modified side of it, we just apply the request there to prevent opening the modified
            // side as separate editor.
            const activeTextEditorControl = this.editorService.activeTextEditorControl;
            if (
                !sideBySide && // we need the current active group to be the target
                !modal && // modal requests must open in the modal overlay
                isDiffEditor(activeTextEditorControl) && // we only support this for active text diff editors
                input.options && // we need options to apply
                input.resource && // we need a request resource to compare with
                source === activeTextEditorControl.getModifiedEditor() && // we need the source of this request to be the modified side of the diff editor
                activeTextEditorControl.getModel() && // we need a target model to compare with
                isEqual(input.resource, activeTextEditorControl.getModel()?.modified.uri) // we need the input resources to match with modified side
            ) {
                const targetEditor = activeTextEditorControl.getModifiedEditor();

                applyTextEditorOptions(input.options, targetEditor, ScrollType.Smooth);

                return targetEditor;
            }

            return null;
        });
    }

    // Open using our normal editor service
    private async doOpenCodeEditor(
        input: IResourceEditorInput,
        source: ICodeEditor | null,
        sideBySide?: boolean,
        modal?: boolean
    ): Promise<ICodeEditor | null> {
        // Special case: we want to detect the request to open an editor that
        // is different from the current one to decide whether the current editor
        // should be pinned or not. This ensures that the source of a navigation
        // is not being replaced by the target. An example is "Goto definition"
        // that otherwise would replace the editor everytime the user navigates.
        const enablePreviewFromCodeNavigation =
            this.configurationService.getValue<IWorkbenchEditorConfiguration>().workbench?.editor
                ?.enablePreviewFromCodeNavigation;
        if (
            !enablePreviewFromCodeNavigation && // we only need to do this if the configuration requires it
            source && // we need to know the origin of the navigation
            !input.options?.pinned && // we only need to look at preview editors that open
            !sideBySide && // we only need to care if editor opens in same group
            !modal && // modal opens in an overlay, not in the source group
            !isEqual(source.getModel()?.uri, input.resource) // we only need to do this if the editor is about to change
        ) {
            for (const visiblePane of this.editorService.visibleEditorPanes) {
                if (getCodeEditor(visiblePane.getControl()) === source) {
                    visiblePane.group.pinEditor();
                    break;
                }
            }
        }

        // Open as editor
        const control = await this.editorService.openEditor(
            input,
            modal ? MODAL_GROUP : sideBySide ? SIDE_GROUP : ACTIVE_GROUP
        );
        if (control) {
            const widget = control.getControl();
            if (isCodeEditor(widget)) {
                return widget;
            }

            if (isCompositeEditor(widget) && isCodeEditor(widget.activeCodeEditor)) {
                return widget.activeCodeEditor;
            }
        }

        return null;
    }
}

registerSingleton(ICodeEditorService, CodeEditorService, InstantiationType.Delayed);
