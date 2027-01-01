/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationTokenSource } from '@vswork/core/common/cancellation.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import * as nls from '@vswork/core/nls.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IWorkspaceTrustRequestService } from '@vswork/platform/workspace/common/workspaceTrust.js';

import { NotebookCellTextModel } from '@/vs/workbench/contrib/notebook/common/model/notebookCellTextModel.js';
import { CellKind, INotebookTextModel, NotebookCellExecutionState } from '@/vs/workbench/contrib/notebook/common/notebookCommon.js';
import { ICellExecutionParticipant, INotebookExecutionService } from '@/vs/workbench/contrib/notebook/common/notebookExecutionService.js';
import { INotebookCellExecution, INotebookExecutionStateService } from '@/vs/workbench/contrib/notebook/common/notebookExecutionStateService.js';
import { INotebookKernelHistoryService, INotebookKernelService } from '@/vs/workbench/contrib/notebook/common/notebookKernelService.js';
import { INotebookLoggingService } from '@/vs/workbench/contrib/notebook/common/notebookLoggingService.js';
import { KernelPickerMRUStrategy } from '@/vs/workbench/contrib/notebook/browser/viewParts/notebookKernelQuickPickStrategy.js';

export class NotebookExecutionService implements INotebookExecutionService, IDisposable {
    declare _serviceBrand: undefined;
    private _activeProxyKernelExecutionToken: CancellationTokenSource | undefined;

    constructor(
        @ICommandService private readonly _commandService: ICommandService,
        @INotebookKernelService
        private readonly _notebookKernelService: INotebookKernelService,
        @INotebookKernelHistoryService
        private readonly _notebookKernelHistoryService: INotebookKernelHistoryService,
        @IWorkspaceTrustRequestService
        private readonly _workspaceTrustRequestService: IWorkspaceTrustRequestService,
        @INotebookLoggingService
        private readonly _logService: INotebookLoggingService,
        @INotebookExecutionStateService
        private readonly _notebookExecutionStateService: INotebookExecutionStateService
    ) {}

    async executeNotebookCells(
        notebook: INotebookTextModel,
        cells: Iterable<NotebookCellTextModel>,
        _contextKeyService: IContextKeyService
    ): Promise<void> {
        const cellsArr = Array.from(cells).filter((c) => c.cellKind === CellKind.Code);
        if (!cellsArr.length) {
            return;
        }

        this._logService.debug(`Execution`, `${JSON.stringify(cellsArr.map((c) => c.handle))}`);
        const message = nls.localize(
            'notebookRunTrust',
            'Executing a notebook cell will run code from this workspace.'
        );
        const trust = await this._workspaceTrustRequestService.requestWorkspaceTrust({ message });
        if (!trust) {
            return;
        }

        // create cell executions
        const cellExecutions: [NotebookCellTextModel, INotebookCellExecution][] = [];
        for (const cell of cellsArr) {
            const cellExe = this._notebookExecutionStateService.getCellExecution(cell.uri);
            if (cellExe) {
                continue;
            }
            cellExecutions.push([
                cell,
                this._notebookExecutionStateService.createCellExecution(notebook.uri, cell.handle)
            ]);
        }

        const kernel = await KernelPickerMRUStrategy.resolveKernel(
            notebook,
            this._notebookKernelService,
            this._notebookKernelHistoryService,
            this._commandService
        );

        if (!kernel) {
            // clear all pending cell executions
            cellExecutions.forEach((cellExe) => cellExe[1].complete({}));
            return;
        }

        this._notebookKernelHistoryService.addMostRecentKernel(kernel);

        // filter cell executions based on selected kernel
        const validCellExecutions: INotebookCellExecution[] = [];
        for (const [cell, cellExecution] of cellExecutions) {
            if (!kernel.supportedLanguages.includes(cell.language)) {
                cellExecution.complete({});
            } else {
                validCellExecutions.push(cellExecution);
            }
        }

        // request execution
        if (validCellExecutions.length > 0) {
            await this.runExecutionParticipants(validCellExecutions);

            this._notebookKernelService.selectKernelForNotebook(kernel, notebook);
            await kernel.executeNotebookCellsRequest(
                notebook.uri,
                validCellExecutions.map((c) => c.cellHandle)
            );
            // the connecting state can change before the kernel resolves executeNotebookCellsRequest
            const unconfirmed = validCellExecutions.filter(
                (exe) => exe.state === NotebookCellExecutionState.Unconfirmed
            );
            if (unconfirmed.length) {
                this._logService.debug(
                    `Execution`,
                    `Completing unconfirmed executions ${JSON.stringify(unconfirmed.map((exe) => exe.cellHandle))}`
                );
                unconfirmed.forEach((exe) => exe.complete({}));
            }
            this._logService.debug(
                `Execution`,
                `Completed executions ${JSON.stringify(validCellExecutions.map((exe) => exe.cellHandle))}`
            );
        }
    }

    async cancelNotebookCellHandles(notebook: INotebookTextModel, cells: Iterable<number>): Promise<void> {
        const cellsArr = Array.from(cells);
        this._logService.debug(`Execution`, `CancelNotebookCellHandles ${JSON.stringify(cellsArr)}`);
        const kernel = this._notebookKernelService.getSelectedOrSuggestedKernel(notebook);
        if (kernel) {
            await kernel.cancelNotebookCellExecution(notebook.uri, cellsArr);
        }
    }

    cancelNotebookCells(notebook: INotebookTextModel, cells: Iterable<NotebookCellTextModel>): Promise<void> {
        this.cancelNotebookCellHandles(
            notebook,
            Array.from(cells, (cell) => cell.handle)
        )?.catch(onUnexpectedError);
        return Promise.resolve();
    }

    private readonly cellExecutionParticipants = new Set<ICellExecutionParticipant>();

    registerExecutionParticipant(participant: ICellExecutionParticipant) {
        this.cellExecutionParticipants.add(participant);
        return toDisposable(() => this.cellExecutionParticipants.delete(participant));
    }

    private async runExecutionParticipants(executions: INotebookCellExecution[]): Promise<void> {
        for (const participant of this.cellExecutionParticipants) {
            await participant.onWillExecuteCell(executions);
        }
    }

    dispose() {
        this._activeProxyKernelExecutionToken?.dispose(true);
    }
}
