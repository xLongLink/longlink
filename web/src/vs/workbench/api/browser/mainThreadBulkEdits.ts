/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { decodeBase64, VSBuffer } from '@vswork/core/common/buffer.js';
import { revive } from '@vswork/core/common/marshalling.js';
import {
    IBulkEditService,
    ResourceFileEdit,
    ResourceTextEdit
} from '@vswork/editor/browser/services/bulkEditService.js';
import { WorkspaceEdit } from '@vswork/editor/common/languages.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';

import { ResourceNotebookCellEdit } from '@/vs/workbench/contrib/bulkEdit/browser/bulkCellEdits.js';
import { CellEditType } from '@/vs/workbench/contrib/notebook/common/notebookCommon.js';
import { extHostNamedCustomer, IExtHostContext } from '@/vs/workbench/services/extensions/common/extHostCustomers.js';
import { SerializableObjectWithBuffers } from '@/vs/workbench/services/extensions/common/proxyIdentifier.js';
import {
    IWorkspaceCellEditDto,
    IWorkspaceEditDto,
    IWorkspaceEditStepDto,
    IWorkspaceFileEditDto,
    MainContext,
    MainThreadBulkEditsShape
} from '@/vs/workbench/api/common/extHost.protocol.js';

@extHostNamedCustomer(MainContext.MainThreadBulkEdits)
export class MainThreadBulkEdits implements MainThreadBulkEditsShape {
    constructor(
        _extHostContext: IExtHostContext,
        @IBulkEditService private readonly _bulkEditService: IBulkEditService,
        @ILogService private readonly _logService: ILogService,
        @IUriIdentityService private readonly _uriIdentService: IUriIdentityService
    ) {}

    dispose(): void {}

    $tryApplyWorkspaceEdit(
        dto: SerializableObjectWithBuffers<IWorkspaceEditDto>,
        undoRedoGroupId?: number,
        isRefactoring?: boolean,
        undoStopBefore?: boolean,
        undoStopAfter?: boolean
    ): Promise<boolean> {
        const edits = reviveWorkspaceEditDto(dto.value, this._uriIdentService);
        return this._bulkEditService
            .apply(edits, { undoRedoGroupId, respectAutoSaveConfig: isRefactoring, undoStopBefore, undoStopAfter })
            .then(
                (res) => res.isApplied,
                (err) => {
                    this._logService.warn(`IGNORING workspace edit: ${err}`);
                    return false;
                }
            );
    }

    $tryApplyWorkspaceEditSequence(dto: SerializableObjectWithBuffers<IWorkspaceEditStepDto[]>): Promise<boolean> {
        if (!this._bulkEditService.applySequence) {
            return Promise.resolve(false);
        }
        const steps = dto.value.map((step) => ({
            edits: reviveWorkspaceEditDto(step.edit, this._uriIdentService),
            undoStopBefore: step.undoStopBefore,
            undoStopAfter: step.undoStopAfter
        }));
        return this._bulkEditService.applySequence(steps).then(
            (res) => res.isApplied,
            (err) => {
                this._logService.warn(`IGNORING workspace edit sequence: ${err}`);
                return false;
            }
        );
    }
}

export function reviveWorkspaceEditDto(
    data: IWorkspaceEditDto,
    uriIdentityService: IUriIdentityService,
    resolveDataTransferFile?: (id: string) => Promise<VSBuffer>
): WorkspaceEdit;
export function reviveWorkspaceEditDto(
    data: IWorkspaceEditDto | undefined,
    uriIdentityService: IUriIdentityService,
    resolveDataTransferFile?: (id: string) => Promise<VSBuffer>
): WorkspaceEdit | undefined;
export function reviveWorkspaceEditDto(
    data: IWorkspaceEditDto | undefined,
    uriIdentityService: IUriIdentityService,
    resolveDataTransferFile?: (id: string) => Promise<VSBuffer>
): WorkspaceEdit | undefined {
    if (!data || !data.edits) {
        return <WorkspaceEdit>data;
    }
    const result = revive<WorkspaceEdit>(data);
    for (const edit of result.edits) {
        if (ResourceTextEdit.is(edit)) {
            edit.resource = uriIdentityService.asCanonicalUri(edit.resource);
        }
        if (ResourceFileEdit.is(edit)) {
            if (edit.options) {
                const inContents = (edit as IWorkspaceFileEditDto).options?.contents;
                if (inContents) {
                    if (inContents.type === 'base64') {
                        edit.options.contents = Promise.resolve(decodeBase64(inContents.value));
                    } else {
                        if (resolveDataTransferFile) {
                            edit.options.contents = resolveDataTransferFile(inContents.id);
                        } else {
                            throw new Error('Could not revive data transfer file');
                        }
                    }
                }
            }
            edit.newResource = edit.newResource && uriIdentityService.asCanonicalUri(edit.newResource);
            edit.oldResource = edit.oldResource && uriIdentityService.asCanonicalUri(edit.oldResource);
        }
        if (ResourceNotebookCellEdit.is(edit)) {
            edit.resource = uriIdentityService.asCanonicalUri(edit.resource);
            const cellEdit = (edit as IWorkspaceCellEditDto).cellEdit;
            if (cellEdit.editType === CellEditType.Replace) {
                edit.cellEdit = {
                    ...cellEdit,
                    cells: cellEdit.cells.map((cell) => ({
                        ...cell,
                        outputs: cell.outputs.map((output) => ({
                            ...output,
                            outputs: output.items.map((item) => {
                                return { mime: item.mime, data: item.valueBytes };
                            })
                        }))
                    }))
                };
            }
        }
    }
    return <WorkspaceEdit>data;
}
