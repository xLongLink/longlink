/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@vswork/core/common/lifecycle.js';
import { localize } from '@vswork/core/nls.js';
import { getIEditor } from '@vswork/editor/browser/editorBrowser.js';
import { ICodeEditorViewState, IDiffEditorViewState } from '@vswork/editor/common/editorCommon.js';
import { ICommandHandler } from '@vswork/platform/commands/common/commands.js';
import { ContextKeyExpr, RawContextKey } from '@vswork/platform/contextkey/common/contextkey.js';
import { IResourceEditorInput, ITextResourceEditorInput } from '@vswork/platform/editor/common/editor.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';

import { IEditorPane, IUntitledTextResourceEditorInput, IUntypedEditorInput } from '@/vs/workbench/common/editor.js';
import { EditorInput } from '@/vs/workbench/common/editor/editorInput.js';
import { IEditorGroup, IEditorGroupsService } from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService, PreferredGroup } from '@/vs/workbench/services/editor/common/editorService.js';

export const inQuickPickContextKeyValue = 'inQuickOpen';
export const InQuickPickContextKey = new RawContextKey<boolean>(
    inQuickPickContextKeyValue,
    false,
    localize('inQuickOpen', 'Whether keyboard focus is inside the quick open control')
);
export const inQuickPickContext = ContextKeyExpr.has(inQuickPickContextKeyValue);

export const defaultQuickAccessContextKeyValue = 'inFilesPicker';
export const defaultQuickAccessContext = ContextKeyExpr.and(
    inQuickPickContext,
    ContextKeyExpr.has(defaultQuickAccessContextKeyValue)
);

export interface IWorkbenchQuickAccessConfiguration {
    readonly workbench: {
        readonly commandPalette: {
            readonly history: number;
            readonly preserveInput: boolean;
            readonly experimental: { readonly suggestCommands: boolean };
        };
        readonly quickOpen: { readonly enableExperimentalNewVersion: boolean; readonly preserveInput: boolean };
    };
}

export function getQuickNavigateHandler(id: string, next?: boolean): ICommandHandler {
    return (accessor) => {
        const keybindingService = accessor.get(IKeybindingService);
        const quickInputService = accessor.get(IQuickInputService);

        const keys = keybindingService.lookupKeybindings(id);
        const quickNavigate = { keybindings: keys };

        quickInputService.navigate(!!next, quickNavigate);
    };
}

export class PickerEditorState extends Disposable {
    private editorViewState:
        | { editor: EditorInput; group: IEditorGroup; state: ICodeEditorViewState | IDiffEditorViewState | undefined }
        | undefined = undefined;

    private readonly openedTransientEditors = new Set<EditorInput>(); // editors that were opened between set and restore

    constructor(
        @IEditorService private readonly editorService: IEditorService,
        @IEditorGroupsService
        private readonly editorGroupsService: IEditorGroupsService
    ) {
        super();
    }

    set(): void {
        if (this.editorViewState) {
            return; // return early if already done
        }

        const activeEditorPane = this.editorService.activeEditorPane;
        if (activeEditorPane) {
            this.editorViewState = {
                group: activeEditorPane.group,
                editor: activeEditorPane.input,
                state: getIEditor(activeEditorPane.getControl())?.saveViewState() ?? undefined
            };
        }
    }

    /**
     * Open a transient editor such that it may be closed when the state is restored.
     * Note that, when the state is restored, if the editor is no longer transient, it will not be closed.
     */
    async openTransientEditor(
        editor:
            IResourceEditorInput | ITextResourceEditorInput | IUntitledTextResourceEditorInput | IUntypedEditorInput,
        group?: PreferredGroup
    ): Promise<IEditorPane | undefined> {
        editor.options = { ...editor.options, transient: true };

        const editorPane = await this.editorService.openEditor(editor, group);
        if (
            editorPane?.input &&
            editorPane.input !== this.editorViewState?.editor &&
            editorPane.group.isTransient(editorPane.input)
        ) {
            this.openedTransientEditors.add(editorPane.input);
        }

        return editorPane;
    }

    async restore(): Promise<void> {
        if (this.editorViewState) {
            for (const editor of this.openedTransientEditors) {
                if (editor.isDirty()) {
                    continue;
                }

                for (const group of this.editorGroupsService.groups) {
                    if (group.isTransient(editor)) {
                        await group.closeEditor(editor, { preserveFocus: true });
                    }
                }
            }

            await this.editorViewState.group.openEditor(this.editorViewState.editor, {
                viewState: this.editorViewState.state,
                preserveFocus: true // important to not close the picker as a result
            });

            this.reset();
        }
    }

    reset() {
        this.editorViewState = undefined;
        this.openedTransientEditors.clear();
    }

    override dispose(): void {
        super.dispose();

        this.reset();
    }
}
