/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Action } from '@vswork/core/common/actions.js';
import { IStringDictionary } from '@vswork/core/common/collections.js';
import { Event } from '@vswork/core/common/event.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';
import type { SingleOrMany } from '@vswork/core/common/types.js';
import { URI } from '@vswork/core/common/uri.js';
import * as nls from '@vswork/core/nls.js';
import { ContextKeyExpr, RawContextKey } from '@vswork/platform/contextkey/common/contextkey.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import { IMarkerData } from '@vswork/platform/markers/common/markers.js';
import { IWorkspace, IWorkspaceFolder } from '@vswork/platform/workspace/common/workspace.js';

import {
    ConfiguringTask,
    ContributedTask,
    CustomTask,
    ITaskEvent,
    ITaskIdentifier,
    ITaskSet,
    Task,
    TaskRunSource,
    TaskSorter
} from '@/vs/workbench/contrib/tasks/common/tasks.js';
import { ITaskSummary, ITaskSystemInfo, ITaskTerminateResponse } from '@/vs/workbench/contrib/tasks/common/taskSystem.js';
export type { ITaskSummary, Task, ITaskTerminateResponse as TaskTerminateResponse };
export const CustomExecutionSupportedContext = new RawContextKey<boolean>(
    'customExecutionSupported',
    false,
    nls.localize(
        'tasks.customExecutionSupported',
        "Whether CustomExecution tasks are supported. Consider using in the when clause of a 'taskDefinition' contribution."
    )
);
export const ShellExecutionSupportedContext = new RawContextKey<boolean>(
    'shellExecutionSupported',
    false,
    nls.localize(
        'tasks.shellExecutionSupported',
        "Whether ShellExecution tasks are supported. Consider using in the when clause of a 'taskDefinition' contribution."
    )
);
export const TaskCommandsRegistered = new RawContextKey<boolean>(
    'taskCommandsRegistered',
    false,
    nls.localize('tasks.taskCommandsRegistered', 'Whether the task commands have been registered yet')
);
export const ProcessExecutionSupportedContext = new RawContextKey<boolean>(
    'processExecutionSupported',
    false,
    nls.localize(
        'tasks.processExecutionSupported',
        "Whether ProcessExecution tasks are supported. Consider using in the when clause of a 'taskDefinition' contribution."
    )
);
export const ServerlessWebContext = new RawContextKey<boolean>(
    'serverlessWebContext',
    false,
    nls.localize('tasks.serverlessWebContext', 'True when in the web with no remote authority.')
);
export const TasksAvailableContext = new RawContextKey<boolean>(
    'tasksAvailable',
    false,
    nls.localize('tasks.tasksAvailable', 'Whether any tasks are available in the workspace.')
);
export const TaskExecutionSupportedContext = ContextKeyExpr.or(
    ContextKeyExpr.and(ShellExecutionSupportedContext, ProcessExecutionSupportedContext),
    CustomExecutionSupportedContext
);

export const ITaskService = createDecorator<ITaskService>('taskService');

export interface ITaskProvider {
    provideTasks(validTypes: IStringDictionary<boolean>): Promise<ITaskSet>;
    resolveTask(task: ConfiguringTask): Promise<ContributedTask | undefined>;
}

export interface IProblemMatcherRunOptions {
    attachProblemMatcher?: boolean;
}

export interface ITaskRunOptions extends IProblemMatcherRunOptions {
    /**
     * Called with the task instance the run executes: either the newly started instance or,
     * when the instance limit is reached, the already active instance. Terminating this
     * instance stops the run, even before its terminal is attached.
     */
    onDidSelectInstance?: (task: Task) => void;
}

export interface ICustomizationProperties {
    group?: string | { kind?: string; isDefault?: boolean };
    problemMatcher?: SingleOrMany<string>;
    isBackground?: boolean;
    color?: string;
    icon?: string;
    inAgents?: boolean;
}

export interface ITaskFilter {
    version?: string;
    type?: string;
    task?: string;
}

interface IWorkspaceTaskResult {
    set: ITaskSet | undefined;
    configurations: { byIdentifier: IStringDictionary<ConfiguringTask> } | undefined;
    hasErrors: boolean;
}

export interface IWorkspaceFolderTaskResult extends IWorkspaceTaskResult {
    workspaceFolder: IWorkspaceFolder;
}

export interface ITaskService {
    readonly _serviceBrand: undefined;
    readonly onDidStateChange: Event<ITaskEvent>;
    /** Fired when task providers are registered or unregistered */
    readonly onDidChangeTaskProviders: Event<void>;
    isReconnected: boolean;
    readonly onDidReconnectToTasks: Event<void>;
    supportsMultipleTaskExecutions: boolean;

    configureAction(): Action;
    run(
        task: Task | undefined,
        options?: ITaskRunOptions,
        runSource?: TaskRunSource
    ): Promise<ITaskSummary | undefined>;
    inTerminal(): boolean;
    getActiveTasks(): Promise<Task[]>;
    getBusyTasks(): Promise<Task[]>;
    terminate(task: Task): Promise<ITaskTerminateResponse>;
    tasks(filter?: ITaskFilter): Promise<Task[]>;
    rerun(terminalInstanceId: number): Promise<void>;
    /**
     * Gets tasks currently known to the task system. Unlike {@link tasks},
     * this does not activate extensions or prompt for workspace trust.
     */
    getKnownTasks(filter?: ITaskFilter): Promise<Task[]>;
    taskTypes(): string[];
    getWorkspaceTasks(runSource?: TaskRunSource): Promise<Map<string, IWorkspaceFolderTaskResult>>;
    getSavedTasks(type: 'persistent' | 'historical'): Promise<(Task | ConfiguringTask)[]>;
    removeRecentlyUsedTask(taskRecentlyUsedKey: string): void;
    getTerminalsForTasks(tasks: SingleOrMany<Task>): URI[] | undefined;
    getTaskProblems(instanceId: number): Map<string, { resources: URI[]; markers: IMarkerData[] }> | undefined;
    /**
     * @param alias The task's name, label or defined identifier.
     */
    getTask(
        workspaceFolder: IWorkspace | IWorkspaceFolder | string,
        alias: string | ITaskIdentifier,
        compareId?: boolean,
        type?: string
    ): Promise<Task | undefined>;
    tryResolveTask(configuringTask: ConfiguringTask): Promise<Task | undefined>;
    createSorter(): TaskSorter;

    getTaskDescription(task: Task | ConfiguringTask): string | undefined;
    customize(
        task: ContributedTask | CustomTask | ConfiguringTask,
        properties?: object,
        openConfig?: boolean
    ): Promise<void>;
    openConfig(task: CustomTask | ConfiguringTask | undefined): Promise<boolean>;

    registerTaskProvider(taskProvider: ITaskProvider, type: string): IDisposable;

    registerTaskSystem(scheme: string, taskSystemInfo: ITaskSystemInfo): void;
    readonly onDidChangeTaskSystemInfo: Event<void>;
    readonly onDidChangeTaskConfig: Event<void>;
    readonly hasTaskSystemInfo: boolean;
    registerSupportedExecutions(custom?: boolean, shell?: boolean, process?: boolean): void;

    extensionCallbackTaskComplete(task: Task, result: number | undefined): Promise<void>;
}

export interface ITaskTerminalStatus {
    terminalId: number;
    status: string;
}
