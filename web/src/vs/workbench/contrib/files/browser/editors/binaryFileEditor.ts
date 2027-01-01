/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '@vswork/core/nls.js';
import { IEditorOptions } from '@vswork/platform/editor/common/editor.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';

import { BaseBinaryResourceEditor } from '@/vs/workbench/browser/parts/editor/binaryEditor.js';
import { isEditorInputWithOptions } from '@/vs/workbench/common/editor.js';
import { DiffEditorInput } from '@/vs/workbench/common/editor/diffEditorInput.js';
import { EditorInput } from '@/vs/workbench/common/editor/editorInput.js';
import { OpenWithEditorPicker } from '@/vs/workbench/services/editor/browser/openWithEditorPicker.js';
import { IEditorGroup } from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import {
    IEditorResolverService,
    ResolvedEditor,
    ResolvedStatus
} from '@/vs/workbench/services/editor/common/editorResolverService.js';
import { BINARY_FILE_EDITOR_ID, BINARY_TEXT_FILE_MODE } from '@/vs/workbench/contrib/files/common/files.js';
import { FileEditorInput } from '@/vs/workbench/contrib/files/browser/editors/fileEditorInput.js';

/**
 * An implementation of editor for binary files that cannot be displayed.
 */
export class BinaryFileEditor extends BaseBinaryResourceEditor {
    static readonly ID = BINARY_FILE_EDITOR_ID;

    constructor(
        group: IEditorGroup,
        @ITelemetryService telemetryService: ITelemetryService,
        @IThemeService themeService: IThemeService,
        @IEditorResolverService
        private readonly editorResolverService: IEditorResolverService,
        @IStorageService storageService: IStorageService,
        @IInstantiationService
        private readonly instantiationService: IInstantiationService
    ) {
        super(
            BinaryFileEditor.ID,
            group,
            { openInternal: (input, options) => this.openInternal(input, options) },
            telemetryService,
            themeService,
            storageService
        );
    }

    private async openInternal(input: EditorInput, options: IEditorOptions | undefined): Promise<void> {
        if (input instanceof FileEditorInput && this.group.activeEditor) {
            // We operate on the active editor here to support re-opening
            // diff editors where `input` may just be one side of the
            // diff editor.
            // Since `openInternal` can only ever be selected from the
            // active editor of the group, this is a safe assumption.
            // (https://github.com/microsoft/vscode/issues/124222)
            const activeEditor = this.group.activeEditor;
            const untypedActiveEditor = activeEditor?.toUntyped();
            if (!untypedActiveEditor) {
                return; // we need untyped editor support
            }

            // Try to let the user pick an editor
            const pickedOptions = await this.instantiationService
                .createInstance(OpenWithEditorPicker)
                .pick({ ...untypedActiveEditor, options: { ...options } });
            if (!pickedOptions) {
                return;
            }

            let resolvedEditor: ResolvedEditor | undefined = await this.editorResolverService.resolveEditor(
                { ...untypedActiveEditor, options: pickedOptions },
                this.group
            );

            if (resolvedEditor === ResolvedStatus.NONE) {
                resolvedEditor = undefined;
            } else if (resolvedEditor === ResolvedStatus.ABORT) {
                return;
            }

            // If the result if a file editor, the user indicated to open
            // the binary file as text. As such we adjust the input for that.
            if (isEditorInputWithOptions(resolvedEditor)) {
                for (const editor of resolvedEditor.editor instanceof DiffEditorInput
                    ? [resolvedEditor.editor.original, resolvedEditor.editor.modified]
                    : [resolvedEditor.editor]) {
                    if (editor instanceof FileEditorInput) {
                        editor.setForceOpenAsText();
                        editor.setPreferredLanguageId(BINARY_TEXT_FILE_MODE); // https://github.com/microsoft/vscode/issues/131076
                    }
                }
            }

            // Replace the active editor with the picked one
            await this.group.replaceEditors([
                {
                    editor: activeEditor,
                    replacement: resolvedEditor?.editor ?? input,
                    options: { ...(resolvedEditor?.options ?? options) }
                }
            ]);
        }
    }

    override getTitle(): string {
        return this.input ? this.input.getName() : localize('binaryFileEditor', 'Binary File Viewer');
    }
}
