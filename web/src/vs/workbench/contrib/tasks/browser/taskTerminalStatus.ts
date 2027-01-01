/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@vswork/core/common/codicons.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable, DisposableMap, DisposableStore, IDisposable } from '@vswork/core/common/lifecycle.js';
import Severity from '@vswork/core/common/severity.js';
import * as nls from '@vswork/core/nls.js';
import {
    AccessibilitySignal,
    IAccessibilitySignalService
} from '@vswork/platform/accessibilitySignal/browser/accessibilitySignalService.js';
import { MarkerSeverity } from '@vswork/platform/markers/common/markers.js';
import { spinningLoading } from '@vswork/platform/theme/common/iconRegistry.js';
import type { IMarker } from '@xterm/xterm';

import { ITerminalInstance } from '@/vs/workbench/contrib/terminal/browser/terminal.js';
import { ITerminalStatus } from '@/vs/workbench/contrib/terminal/common/terminal.js';
import { AbstractProblemCollector, StartStopProblemCollector } from '@/vs/workbench/contrib/tasks/common/problemCollectors.js';
import {
    ITaskGeneralEvent,
    ITaskProcessEndedEvent,
    ITaskProcessStartedEvent,
    TaskEventKind,
    TaskRunType
} from '@/vs/workbench/contrib/tasks/common/tasks.js';
import { ITaskService, Task } from '@/vs/workbench/contrib/tasks/common/taskService.js';

interface ITerminalData extends IDisposable {
    terminal: ITerminalInstance;
    task: Task;
    status: ITerminalStatus;
    problemMatcher: AbstractProblemCollector;
    taskRunEnded: boolean;
}

const TASK_TERMINAL_STATUS_ID = 'task_terminal_status';
export const ACTIVE_TASK_STATUS: ITerminalStatus = {
    id: TASK_TERMINAL_STATUS_ID,
    icon: spinningLoading,
    severity: Severity.Info,
    tooltip: nls.localize('taskTerminalStatus.active', 'Task is running')
};
export const SUCCEEDED_TASK_STATUS: ITerminalStatus = {
    id: TASK_TERMINAL_STATUS_ID,
    icon: Codicon.check,
    severity: Severity.Info,
    tooltip: nls.localize('taskTerminalStatus.succeeded', 'Task succeeded')
};
const SUCCEEDED_INACTIVE_TASK_STATUS: ITerminalStatus = {
    id: TASK_TERMINAL_STATUS_ID,
    icon: Codicon.check,
    severity: Severity.Info,
    tooltip: nls.localize('taskTerminalStatus.succeededInactive', 'Task succeeded and waiting...')
};
export const FAILED_TASK_STATUS: ITerminalStatus = {
    id: TASK_TERMINAL_STATUS_ID,
    icon: Codicon.error,
    severity: Severity.Error,
    tooltip: nls.localize('taskTerminalStatus.errors', 'Task has errors')
};
const FAILED_INACTIVE_TASK_STATUS: ITerminalStatus = {
    id: TASK_TERMINAL_STATUS_ID,
    icon: Codicon.error,
    severity: Severity.Error,
    tooltip: nls.localize('taskTerminalStatus.errorsInactive', 'Task has errors and is waiting...')
};
const WARNING_TASK_STATUS: ITerminalStatus = {
    id: TASK_TERMINAL_STATUS_ID,
    icon: Codicon.warning,
    severity: Severity.Warning,
    tooltip: nls.localize('taskTerminalStatus.warnings', 'Task has warnings')
};
const WARNING_INACTIVE_TASK_STATUS: ITerminalStatus = {
    id: TASK_TERMINAL_STATUS_ID,
    icon: Codicon.warning,
    severity: Severity.Warning,
    tooltip: nls.localize('taskTerminalStatus.warningsInactive', 'Task has warnings and is waiting...')
};
const INFO_TASK_STATUS: ITerminalStatus = {
    id: TASK_TERMINAL_STATUS_ID,
    icon: Codicon.info,
    severity: Severity.Info,
    tooltip: nls.localize('taskTerminalStatus.infos', 'Task has infos')
};
const INFO_INACTIVE_TASK_STATUS: ITerminalStatus = {
    id: TASK_TERMINAL_STATUS_ID,
    icon: Codicon.info,
    severity: Severity.Info,
    tooltip: nls.localize('taskTerminalStatus.infosInactive', 'Task has infos and is waiting...')
};

export class TaskTerminalStatus extends Disposable {
    private terminalMap: DisposableMap<number, ITerminalData> = this._register(new DisposableMap());
    constructor(
        @ITaskService taskService: ITaskService,
        @IAccessibilitySignalService
        private readonly _accessibilitySignalService: IAccessibilitySignalService
    ) {
        super();
        this._register(
            taskService.onDidStateChange((event) => {
                switch (event.kind) {
                    case TaskEventKind.ProcessStarted:
                    case TaskEventKind.Active:
                        this.eventActive(event);
                        break;
                    case TaskEventKind.Inactive:
                        this.eventInactive(event);
                        break;
                    case TaskEventKind.ProcessEnded:
                        this.eventEnd(event);
                        break;
                }
            })
        );
    }

    addTerminal(task: Task, terminal: ITerminalInstance, problemMatcher: AbstractProblemCollector) {
        const status: ITerminalStatus = { id: TASK_TERMINAL_STATUS_ID, severity: Severity.Info };
        terminal.statusList.add(status);
        const store = new DisposableStore();
        let marker: IMarker | undefined;
        store.add(
            problemMatcher.onDidFindFirstMatch(() => {
                marker = terminal.registerMarker();
                if (marker) {
                    store.add(marker);
                }
            })
        );
        store.add(
            problemMatcher.onDidFindErrors(() => {
                if (marker) {
                    terminal.addBufferMarker({
                        marker,
                        hoverMessage: nls.localize('task.watchFirstError', 'Beginning of detected errors for this run'),
                        disableCommandStorage: true
                    });
                }
            })
        );
        store.add(
            problemMatcher.onDidRequestInvalidateLastMarker(() => {
                marker?.dispose();
                marker = undefined;
            })
        );

        store.add(
            terminal.onDisposed(() => {
                this.terminalMap.deleteAndDispose(terminal.instanceId);
            })
        );

        this.terminalMap.set(terminal.instanceId, {
            terminal,
            task,
            status,
            problemMatcher,
            taskRunEnded: false,
            dispose() {
                store.dispose();
            }
        });
    }

    private terminalFromEvent(event: { terminalId: number | undefined }): ITerminalData | undefined {
        if (!Object.hasOwn(event, 'terminalId') || !event.terminalId) {
            return undefined;
        }
        return this.terminalMap.get(event.terminalId);
    }

    private eventEnd(event: ITaskProcessEndedEvent) {
        const terminalData = this.terminalFromEvent(event);
        if (!terminalData) {
            return;
        }
        terminalData.taskRunEnded = true;
        terminalData.terminal.statusList.remove(terminalData.status);
        if (
            event.exitCode === 0 &&
            (!terminalData.problemMatcher.maxMarkerSeverity ||
                terminalData.problemMatcher.maxMarkerSeverity < MarkerSeverity.Warning)
        ) {
            this._accessibilitySignalService.playSignal(AccessibilitySignal.taskCompleted)?.catch(onUnexpectedError);
            if (terminalData.task.configurationProperties.isBackground) {
                for (const status of terminalData.terminal.statusList.statuses) {
                    terminalData.terminal.statusList.remove(status);
                }
            } else {
                terminalData.terminal.statusList.add(SUCCEEDED_TASK_STATUS);
            }
        } else if (
            event.exitCode ||
            (terminalData.problemMatcher.maxMarkerSeverity !== undefined &&
                terminalData.problemMatcher.maxMarkerSeverity === MarkerSeverity.Error)
        ) {
            this._accessibilitySignalService.playSignal(AccessibilitySignal.taskFailed)?.catch(onUnexpectedError);
            terminalData.terminal.statusList.add(FAILED_TASK_STATUS);
        } else if (terminalData.problemMatcher.maxMarkerSeverity === MarkerSeverity.Warning) {
            this._accessibilitySignalService.playSignal(AccessibilitySignal.taskFailed)?.catch(onUnexpectedError);
            terminalData.terminal.statusList.add(WARNING_TASK_STATUS);
        } else if (terminalData.problemMatcher.maxMarkerSeverity === MarkerSeverity.Info) {
            terminalData.terminal.statusList.add(INFO_TASK_STATUS);
        }
    }

    private eventInactive(event: ITaskGeneralEvent) {
        const terminalData = this.terminalFromEvent(event);
        if (!terminalData || !terminalData.problemMatcher || terminalData.taskRunEnded) {
            return;
        }
        terminalData.terminal.statusList.remove(terminalData.status);
        if (terminalData.problemMatcher.numberOfMatches === 0) {
            this._accessibilitySignalService.playSignal(AccessibilitySignal.taskCompleted)?.catch(onUnexpectedError);
            terminalData.terminal.statusList.add(SUCCEEDED_INACTIVE_TASK_STATUS);
        } else if (terminalData.problemMatcher.maxMarkerSeverity === MarkerSeverity.Error) {
            this._accessibilitySignalService.playSignal(AccessibilitySignal.taskFailed)?.catch(onUnexpectedError);
            terminalData.terminal.statusList.add(FAILED_INACTIVE_TASK_STATUS);
        } else if (terminalData.problemMatcher.maxMarkerSeverity === MarkerSeverity.Warning) {
            terminalData.terminal.statusList.add(WARNING_INACTIVE_TASK_STATUS);
        } else if (terminalData.problemMatcher.maxMarkerSeverity === MarkerSeverity.Info) {
            terminalData.terminal.statusList.add(INFO_INACTIVE_TASK_STATUS);
        }
    }

    private eventActive(event: ITaskGeneralEvent | ITaskProcessStartedEvent) {
        const terminalData = this.terminalFromEvent(event);
        if (!terminalData) {
            return;
        }
        terminalData.taskRunEnded = false;
        terminalData.terminal.statusList.remove(terminalData.status);
        // We don't want to show an infinite status for a background task that doesn't have a problem matcher.
        if (
            terminalData.problemMatcher instanceof StartStopProblemCollector ||
            terminalData.problemMatcher?.problemMatchers.length > 0 ||
            event.runType === TaskRunType.SingleRun
        ) {
            terminalData.terminal.statusList.add(ACTIVE_TASK_STATUS);
        }
    }
}
