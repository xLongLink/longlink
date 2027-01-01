/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';
import { isObject } from '@vswork/core/common/types.js';
import { URI } from '@vswork/core/common/uri.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import { IProgress, IProgressStep } from '@vswork/platform/progress/common/progress.js';
import { UndoRedoSource } from '@vswork/platform/undoRedo/common/undoRedo.js';

import {
    IWorkspaceFileEdit,
    IWorkspaceTextEdit,
    TextEdit,
    WorkspaceEdit,
    WorkspaceEditMetadata,
    WorkspaceFileEditOptions
} from '@/vs/editor/common/languages.js';
import { TextModelEditSource } from '@/vs/editor/common/textModelEditSource.js';
import { ICodeEditor } from '@/vs/editor/browser/editorBrowser.js';

export const IBulkEditService = createDecorator<IBulkEditService>('IWorkspaceEditService');

export class ResourceEdit {
    protected constructor(readonly metadata?: WorkspaceEditMetadata) {}

    static convert(edit: WorkspaceEdit): ResourceEdit[] {
        return edit.edits.map((edit) => {
            if (ResourceTextEdit.is(edit)) {
                return ResourceTextEdit.lift(edit);
            }

            if (ResourceFileEdit.is(edit)) {
                return ResourceFileEdit.lift(edit);
            }
            throw new Error('Unsupported edit');
        });
    }
}

export class ResourceTextEdit extends ResourceEdit implements IWorkspaceTextEdit {
    static is(candidate: unknown): candidate is IWorkspaceTextEdit {
        if (candidate instanceof ResourceTextEdit) {
            return true;
        }
        return (
            isObject(candidate) &&
            URI.isUri((<IWorkspaceTextEdit>candidate).resource) &&
            isObject((<IWorkspaceTextEdit>candidate).textEdit)
        );
    }

    static lift(edit: IWorkspaceTextEdit): ResourceTextEdit {
        if (edit instanceof ResourceTextEdit) {
            return edit;
        } else {
            return new ResourceTextEdit(edit.resource, edit.textEdit, edit.versionId, edit.metadata);
        }
    }

    constructor(
        readonly resource: URI,
        readonly textEdit: TextEdit,
        readonly versionId: number | undefined = undefined,
        metadata?: WorkspaceEditMetadata
    ) {
        super(metadata);
    }
}

export class ResourceFileEdit extends ResourceEdit implements IWorkspaceFileEdit {
    static is(candidate: unknown): candidate is IWorkspaceFileEdit {
        if (candidate instanceof ResourceFileEdit) {
            return true;
        } else {
            return (
                isObject(candidate) &&
                (Boolean((<IWorkspaceFileEdit>candidate).newResource) ||
                    Boolean((<IWorkspaceFileEdit>candidate).oldResource))
            );
        }
    }

    static lift(edit: IWorkspaceFileEdit): ResourceFileEdit {
        if (edit instanceof ResourceFileEdit) {
            return edit;
        } else {
            return new ResourceFileEdit(edit.oldResource, edit.newResource, edit.options, edit.metadata);
        }
    }

    constructor(
        readonly oldResource: URI | undefined,
        readonly newResource: URI | undefined,
        readonly options: WorkspaceFileEditOptions = {},
        metadata?: WorkspaceEditMetadata
    ) {
        super(metadata);
    }
}

export interface IBulkEditOptions {
    editor?: ICodeEditor;
    progress?: IProgress<IProgressStep>;
    token?: CancellationToken;
    showPreview?: boolean;
    label?: string;
    code?: string;
    quotableLabel?: string;
    undoRedoSource?: UndoRedoSource;
    undoRedoGroupId?: number;
    undoStopBefore?: boolean;
    undoStopAfter?: boolean;
    confirmBeforeUndo?: boolean;
    respectAutoSaveConfig?: boolean;
    reason?: TextModelEditSource;
}

export interface IBulkEditStep {
    readonly edits: ResourceEdit[] | WorkspaceEdit;
    readonly undoStopBefore?: boolean;
    readonly undoStopAfter?: boolean;
}

export interface IBulkEditResult {
    ariaSummary: string;
    isApplied: boolean;
}

export type IBulkEditPreviewHandler = (edits: ResourceEdit[], options?: IBulkEditOptions) => Promise<ResourceEdit[]>;

export interface IBulkEditService {
    readonly _serviceBrand: undefined;

    hasPreviewHandler(): boolean;

    setPreviewHandler(handler: IBulkEditPreviewHandler): IDisposable;

    apply(edit: ResourceEdit[] | WorkspaceEdit, options?: IBulkEditOptions): Promise<IBulkEditResult>;

    applySequence?(steps: readonly IBulkEditStep[], options?: IBulkEditOptions): Promise<IBulkEditResult>;
}
