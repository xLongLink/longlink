/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as nls from '@vswork/core/nls.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IWorkspaceFolder } from '@vswork/platform/workspace/common/workspace.js';

import { ExecutionEngine } from '@/vs/workbench/contrib/tasks/common/tasks.js';
import { ITaskFilter, ITaskService } from '@/vs/workbench/contrib/tasks/common/taskService.js';
import { ITaskSystem } from '@/vs/workbench/contrib/tasks/common/taskSystem.js';
import { AbstractTaskService, IWorkspaceFolderConfigurationResult } from '@/vs/workbench/contrib/tasks/browser/abstractTaskService.js';

export class TaskService extends AbstractTaskService {
    private static readonly ProcessTaskSystemSupportMessage = nls.localize(
        'taskService.processTaskSystem',
        'Process task system is not support in the web.'
    );

    protected _getTaskSystem(): ITaskSystem {
        if (this._taskSystem) {
            return this._taskSystem;
        }
        if (this.executionEngine !== ExecutionEngine.Terminal) {
            throw new Error(TaskService.ProcessTaskSystemSupportMessage);
        }
        this._taskSystem = this._createTerminalTaskSystem();
        this._taskSystemListeners = [
            this._taskSystem.onDidStateChange((event) => {
                this._taskRunningState.set(this._taskSystem!.isActiveSync());
                this._onDidStateChange.fire(event);
            })
        ];
        return this._taskSystem;
    }

    protected _computeLegacyConfiguration(
        _workspaceFolder: IWorkspaceFolder
    ): Promise<IWorkspaceFolderConfigurationResult> {
        throw new Error(TaskService.ProcessTaskSystemSupportMessage);
    }

    protected _versionAndEngineCompatible(_filter?: ITaskFilter): boolean {
        return this.executionEngine === ExecutionEngine.Terminal;
    }
}

registerSingleton(ITaskService, TaskService, InstantiationType.Delayed);
