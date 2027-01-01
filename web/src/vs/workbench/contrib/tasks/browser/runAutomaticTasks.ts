/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import * as resources from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import * as nls from '@vswork/core/nls.js';
import { Action2 } from '@vswork/platform/actions/common/actions.js';
import { ConfigurationTarget, IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { INotificationService, Severity } from '@vswork/platform/notification/common/notification.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IQuickInputService, IQuickPickItem } from '@vswork/platform/quickinput/common/quickInput.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';
import { IWorkspaceTrustManagementService } from '@vswork/platform/workspace/common/workspaceTrust.js';

import { IWorkbenchContribution } from '@/vs/workbench/common/contributions.js';
import {
    IWorkspaceTaskSource,
    RunOnOptions,
    Task,
    TaskRunSource,
    TASKS_CATEGORY,
    TaskSource,
    TaskSourceKind,
    WorkspaceFileTaskSource
} from '@/vs/workbench/contrib/tasks/common/tasks.js';
import { ITaskService, IWorkspaceFolderTaskResult } from '@/vs/workbench/contrib/tasks/common/taskService.js';

const HAS_PROMPTED_FOR_AUTOMATIC_TASKS = 'task.hasPromptedForAutomaticTasks.v2';
const ALLOW_AUTOMATIC_TASKS = 'task.allowAutomaticTasks';

export class RunAutomaticTasks extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.runAutomaticTasks';

    private _hasRunTasks: boolean = false;
    private _trustVersion = 0;
    constructor(
        @ITaskService private readonly _taskService: ITaskService,
        @IConfigurationService
        private readonly _configurationService: IConfigurationService,
        @IWorkspaceTrustManagementService
        private readonly _workspaceTrustManagementService: IWorkspaceTrustManagementService,
        @ILogService private readonly _logService: ILogService,
        @IStorageService private readonly _storageService: IStorageService,
        @INotificationService
        private readonly _notificationService: INotificationService,
        @IOpenerService private readonly _openerService: IOpenerService
    ) {
        super();
        if (this._taskService.isReconnected) {
            this._tryRunTasks().catch((error) => this._logService.error('Automatic task execution failed', error));
        } else {
            this._register(
                Event.once(this._taskService.onDidReconnectToTasks)(() => {
                    this._tryRunTasks().catch((error) =>
                        this._logService.error('Automatic task execution failed', error)
                    );
                })
            );
        }
        this._register(
            this._workspaceTrustManagementService.onDidChangeTrust((trusted) => {
                if (!trusted) {
                    this._trustVersion++;
                }
                this._tryRunTasks().catch((error) => this._logService.error('Automatic task execution failed', error));
            })
        );
    }

    private _canRunTasks(trustVersion: number): boolean {
        const canRun =
            !this._store.isDisposed &&
            trustVersion === this._trustVersion &&
            this._workspaceTrustManagementService.isWorkspaceTrusted();
        if (!canRun) {
            this._logService.trace('RunAutomaticTasks: Cancelled pending automatic tasks.');
        }
        return canRun;
    }

    private async _tryRunTasks() {
        if (!this._workspaceTrustManagementService.isWorkspaceTrusted()) {
            return;
        }
        const { value, userValue } = this._configurationService.inspect<string>(ALLOW_AUTOMATIC_TASKS);
        // If user explicitly set it to 'off', don't run or prompt
        if (this._hasRunTasks || (value === 'off' && userValue !== undefined)) {
            return;
        }
        this._hasRunTasks = true;
        const trustVersion = this._trustVersion;
        this._logService.trace('RunAutomaticTasks: Trying to run tasks.');
        // Wait until we have task system info (the extension host and workspace folders are available).
        while (this._canRunTasks(trustVersion) && !this._taskService.hasTaskSystemInfo) {
            this._logService.trace('RunAutomaticTasks: Awaiting task system info.');
            await Event.toPromise(
                Event.filter(this._taskService.onDidChangeTaskSystemInfo, () => this._taskService.hasTaskSystemInfo),
                this._store
            );
        }
        if (!this._canRunTasks(trustVersion)) {
            return;
        }
        let workspaceTasks = await this._taskService.getWorkspaceTasks(TaskRunSource.FolderOpen);
        if (!this._canRunTasks(trustVersion)) {
            return;
        }
        this._logService.trace(`RunAutomaticTasks: Found ${workspaceTasks.size} automatic tasks`);

        let autoTasks = this._findAutoTasks(this._taskService, workspaceTasks);
        this._logService.trace(`RunAutomaticTasks: taskNames=${JSON.stringify(autoTasks.taskNames)}`);

        // As seen in some cases with the Remote SSH extension, the tasks configuration is loaded after we have come
        // to this point. Let's give it some extra time.
        if (autoTasks.taskNames.length === 0) {
            const updatedWithinTimeout = await Promise.race([
                new Promise<boolean>((resolve) => {
                    Event.toPromise(Event.once(this._taskService.onDidChangeTaskConfig))
                        .then(() => resolve(true))
                        .catch(onUnexpectedError);
                }),
                new Promise<boolean>((resolve) => {
                    const timer = setTimeout(() => {
                        clearTimeout(timer);
                        resolve(false);
                    }, 10000);
                })
            ]);

            if (!this._canRunTasks(trustVersion)) {
                return;
            }
            if (!updatedWithinTimeout) {
                this._logService.trace(
                    `RunAutomaticTasks: waited some extra time, but no update of tasks configuration`
                );
                return;
            }

            workspaceTasks = await this._taskService.getWorkspaceTasks(TaskRunSource.FolderOpen);
            if (!this._canRunTasks(trustVersion)) {
                return;
            }
            autoTasks = this._findAutoTasks(this._taskService, workspaceTasks);
            this._logService.trace(`RunAutomaticTasks: updated taskNames=${JSON.stringify(autoTasks.taskNames)}`);
        }

        await this._runWithPermission(
            this._taskService,
            this._configurationService,
            this._storageService,
            this._notificationService,
            this._openerService,
            autoTasks.tasks,
            autoTasks.taskNames,
            autoTasks.locations,
            trustVersion
        );
    }

    private async _runTasks(
        taskService: ITaskService,
        tasks: Array<Task | Promise<Task | undefined>>,
        trustVersion: number
    ) {
        await Promise.all(
            tasks.map(async (task) => {
                const taskToRun = await task;
                if (taskToRun && this._canRunTasks(trustVersion)) {
                    await taskService.run(taskToRun);
                }
            })
        );
    }

    private _getTaskSource(source: TaskSource): URI | undefined {
        const taskKind = TaskSourceKind.toConfigurationTarget(source.kind);
        switch (taskKind) {
            case ConfigurationTarget.WORKSPACE_FOLDER: {
                return resources.joinPath(
                    (<IWorkspaceTaskSource>source).config.workspaceFolder!.uri,
                    (<IWorkspaceTaskSource>source).config.file
                );
            }
            case ConfigurationTarget.WORKSPACE: {
                return (<WorkspaceFileTaskSource>source).config.workspace?.configuration ?? undefined;
            }
        }
        return undefined;
    }

    private _findAutoTasks(
        taskService: ITaskService,
        workspaceTaskResult: Map<string, IWorkspaceFolderTaskResult>
    ): { tasks: Array<Task | Promise<Task | undefined>>; taskNames: Array<string>; locations: Map<string, URI> } {
        const tasks = new Array<Task | Promise<Task | undefined>>();
        const taskNames = new Array<string>();
        const locations = new Map<string, URI>();

        if (workspaceTaskResult) {
            workspaceTaskResult.forEach((resultElement) => {
                if (resultElement.set) {
                    resultElement.set.tasks.forEach((task) => {
                        if (task.runOptions.runOn === RunOnOptions.folderOpen) {
                            tasks.push(task);
                            taskNames.push(task._label);
                            const location = this._getTaskSource(task._source);
                            if (location) {
                                locations.set(location.fsPath, location);
                            }
                        }
                    });
                }
                if (resultElement.configurations) {
                    for (const configuredTask of Object.values(resultElement.configurations.byIdentifier)) {
                        if (configuredTask.runOptions.runOn === RunOnOptions.folderOpen) {
                            tasks.push(
                                new Promise<Task | undefined>((resolve) => {
                                    taskService
                                        .getTask(resultElement.workspaceFolder, configuredTask._id, true)
                                        .then((task) => resolve(task))
                                        .catch(onUnexpectedError);
                                })
                            );
                            if (configuredTask._label) {
                                taskNames.push(configuredTask._label);
                            } else {
                                taskNames.push(configuredTask.configures.task as string);
                            }
                            const location = this._getTaskSource(configuredTask._source);
                            if (location) {
                                locations.set(location.fsPath, location);
                            }
                        }
                    }
                }
            });
        }
        return { tasks, taskNames, locations };
    }

    private async _runWithPermission(
        taskService: ITaskService,
        configurationService: IConfigurationService,
        storageService: IStorageService,
        notificationService: INotificationService,
        openerService: IOpenerService,
        tasks: (Task | Promise<Task | undefined>)[],
        taskNames: string[],
        locations: Map<string, URI>,
        trustVersion: number
    ) {
        if (taskNames.length === 0 || !this._canRunTasks(trustVersion)) {
            return;
        }
        if (configurationService.getValue(ALLOW_AUTOMATIC_TASKS) === 'on') {
            await this._runTasks(taskService, tasks, trustVersion);
            return;
        }
        const hasShownPromptForAutomaticTasks = storageService.getBoolean(
            HAS_PROMPTED_FOR_AUTOMATIC_TASKS,
            StorageScope.WORKSPACE,
            false
        );
        if (hasShownPromptForAutomaticTasks) {
            return;
        }
        // We have automatic tasks - prompt to allow.
        const allow = await this._showPrompt(
            notificationService,
            storageService,
            openerService,
            configurationService,
            taskNames,
            locations
        );
        if (allow && this._canRunTasks(trustVersion)) {
            await this._runTasks(taskService, tasks, trustVersion);
        }
    }

    private _showPrompt(
        notificationService: INotificationService,
        storageService: IStorageService,
        openerService: IOpenerService,
        configurationService: IConfigurationService,
        taskNames: string[],
        locations: Map<string, URI>
    ): Promise<boolean> {
        return new Promise<boolean>((resolve) => {
            notificationService.prompt(
                Severity.Info,
                nls.localize(
                    'tasks.run.allowAutomatic',
                    'This workspace has tasks ({0}) defined ({1}) that can launch processes automatically when you open this workspace. Do you want to allow automatic tasks to run in all trusted workspaces?',
                    taskNames.join(', '),
                    Array.from(locations.keys()).join(', ')
                ),
                [
                    {
                        label: nls.localize('allow', 'Allow'),
                        run: () => {
                            resolve(true);
                            configurationService
                                .updateValue(ALLOW_AUTOMATIC_TASKS, 'on', ConfigurationTarget.USER)
                                ?.catch(onUnexpectedError);
                        }
                    },
                    {
                        label: nls.localize('disallow', 'Disallow'),
                        run: () => {
                            resolve(false);
                            configurationService
                                .updateValue(ALLOW_AUTOMATIC_TASKS, 'off', ConfigurationTarget.USER)
                                ?.catch(onUnexpectedError);
                        }
                    },
                    {
                        label:
                            locations.size === 1
                                ? nls.localize('openTask', 'Open File')
                                : nls.localize('openTasks', 'Open Files'),
                        run: async () => {
                            for (const location of locations) {
                                await openerService.open(location[1]);
                            }
                            resolve(false);
                        }
                    }
                ],
                { onCancel: () => resolve(false) }
            );
            storageService.store(HAS_PROMPTED_FOR_AUTOMATIC_TASKS, true, StorageScope.WORKSPACE, StorageTarget.MACHINE);
        });
    }
}

export class ManageAutomaticTaskRunning extends Action2 {
    public static readonly ID = 'workbench.action.tasks.manageAutomaticRunning';
    public static readonly LABEL = nls.localize(
        'workbench.action.tasks.manageAutomaticRunning',
        'Manage Automatic Tasks'
    );

    constructor() {
        super({ id: ManageAutomaticTaskRunning.ID, title: ManageAutomaticTaskRunning.LABEL, category: TASKS_CATEGORY });
    }

    public async run(accessor: ServicesAccessor): Promise<void> {
        const quickInputService = accessor.get(IQuickInputService);
        const configurationService = accessor.get(IConfigurationService);
        const allowItem: IQuickPickItem = {
            label: nls.localize('workbench.action.tasks.allowAutomaticTasks', 'Allow Automatic Tasks')
        };
        const disallowItem: IQuickPickItem = {
            label: nls.localize('workbench.action.tasks.disallowAutomaticTasks', 'Disallow Automatic Tasks')
        };
        const value = await quickInputService.pick([allowItem, disallowItem], { canPickMany: false });
        if (!value) {
            return;
        }
        await configurationService.updateValue(
            ALLOW_AUTOMATIC_TASKS,
            value === allowItem ? 'on' : 'off',
            ConfigurationTarget.USER
        );
    }
}
