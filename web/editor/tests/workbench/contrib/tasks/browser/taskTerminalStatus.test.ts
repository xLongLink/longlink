/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { deepStrictEqual, ok } from 'assert';

import { importAMDNodeModule } from '@vswork/core/amdX.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable, DisposableStore } from '@vswork/core/common/lifecycle.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import {
    AccessibilitySignal,
    IAccessibilitySignalService
} from '@vswork/platform/accessibilitySignal/browser/accessibilitySignalService.js';
import { IMarker } from '@vswork/platform/markers/common/markers.js';
import { MarkerService } from '@vswork/platform/markers/common/markerService.js';
import { BufferMarkCapability } from '@vswork/platform/terminal/common/capabilities/bufferMarkCapability.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { TestXtermLogger } from '@vswork/platform/tests/terminal/common/terminalTestHelpers.js';

import {
    ACTIVE_TASK_STATUS,
    FAILED_TASK_STATUS,
    SUCCEEDED_TASK_STATUS,
    TaskTerminalStatus
} from '../../../../../../src/vs/workbench/contrib/tasks/browser/taskTerminalStatus.js';
import {
    AbstractProblemCollector,
    WatchingProblemCollector
} from '../../../../../../src/vs/workbench/contrib/tasks/common/problemCollectors.js';
import { ApplyToKind, FileLocationKind } from '../../../../../../src/vs/workbench/contrib/tasks/common/problemMatcher.js';
import { CommonTask, ITaskEvent, TaskEventKind, TaskRunType } from '../../../../../../src/vs/workbench/contrib/tasks/common/tasks.js';
import { ITaskService, Task } from '../../../../../../src/vs/workbench/contrib/tasks/common/taskService.js';
import { ITerminalInstance } from '../../../../../../src/vs/workbench/contrib/terminal/browser/terminal.js';
import {
    ITerminalStatusList,
    TerminalStatusList
} from '../../../../../../src/vs/workbench/contrib/terminal/browser/terminalStatusList.js';
import { writeP } from '../../../../../../src/vs/workbench/contrib/terminal/browser/terminalTestHelpers.js';
import { LineDataEventAddon } from '../../../../../../src/vs/workbench/contrib/terminal/browser/xterm/lineDataEventAddon.js';
import { ITerminalStatus } from '../../../../../../src/vs/workbench/contrib/terminal/common/terminal.js';

class TestTaskService implements Partial<ITaskService> {
    private readonly _onDidStateChange: Emitter<ITaskEvent> = new Emitter();
    public get onDidStateChange(): Event<ITaskEvent> {
        return this._onDidStateChange.event;
    }
    public triggerStateChange(event: Partial<ITaskEvent>): void {
        this._onDidStateChange.fire(event as ITaskEvent);
    }
}

class TestaccessibilitySignalService implements Partial<IAccessibilitySignalService> {
    async playSignal(_cue: AccessibilitySignal): Promise<void> {}
}

class TestTerminal extends Disposable implements Partial<ITerminalInstance> {
    statusList: TerminalStatusList = this._register(new TerminalStatusList(new TestConfigurationService()));
    constructor() {
        super();
    }
    override dispose(): void {
        super.dispose();
    }

    private readonly _onDisposed = this._register(new Emitter<ITerminalInstance>());
    readonly onDisposed = this._onDisposed.event;
}

class TestTask extends CommonTask {
    constructor() {
        super('test', undefined, undefined, {}, {}, { kind: '', label: '' });
    }

    protected getFolderId(): string | undefined {
        throw new Error('Method not implemented.');
    }
    protected fromObject(_object: unknown): Task {
        throw new Error('Method not implemented.');
    }
}

class TestProblemCollector extends Disposable implements Partial<AbstractProblemCollector> {
    protected readonly _onDidFindFirstMatch = new Emitter<void>();
    readonly onDidFindFirstMatch = this._onDidFindFirstMatch.event;
    protected readonly _onDidFindErrors = new Emitter<IMarker[]>();
    readonly onDidFindErrors = this._onDidFindErrors.event;
    protected readonly _onDidRequestInvalidateLastMarker = new Emitter<void>();
    readonly onDidRequestInvalidateLastMarker = this._onDidRequestInvalidateLastMarker.event;
}

suite('Task Terminal Status', () => {
    let instantiationService: TestInstantiationService;
    let taskService: TestTaskService;
    let taskTerminalStatus: TaskTerminalStatus;
    let testTerminal: ITerminalInstance;
    let testTask: Task;
    let problemCollector: AbstractProblemCollector;
    let accessibilitySignalService: TestaccessibilitySignalService;
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    setup(() => {
        instantiationService = store.add(new TestInstantiationService());
        taskService = new TestTaskService();
        accessibilitySignalService = new TestaccessibilitySignalService();
        taskTerminalStatus = store.add(
            new TaskTerminalStatus(
                upcastPartial<ITaskService>(taskService),
                upcastPartial<IAccessibilitySignalService>(accessibilitySignalService)
            )
        );
        testTerminal = store.add(instantiationService.createInstance(TestTerminal)) as unknown as ITerminalInstance;
        testTask = instantiationService.createInstance(TestTask) as unknown as Task;
        problemCollector = store.add(
            instantiationService.createInstance(TestProblemCollector)
        ) as unknown as AbstractProblemCollector;
    });
    test('Should add failed status when there is an exit code on task end', () => {
        taskTerminalStatus.addTerminal(testTask, testTerminal, problemCollector);
        taskService.triggerStateChange({ kind: TaskEventKind.ProcessStarted });
        assertStatus(testTerminal.statusList, ACTIVE_TASK_STATUS);
        taskService.triggerStateChange({ kind: TaskEventKind.Inactive });
        assertStatus(testTerminal.statusList, SUCCEEDED_TASK_STATUS);
        taskService.triggerStateChange({ kind: TaskEventKind.End });
        ok(testTerminal.statusList.primary?.id === FAILED_TASK_STATUS.id, 'terminal status should be updated');
    });
    test('Should add active status when a non-background task is run for a second time in the same terminal', () => {
        taskTerminalStatus.addTerminal(testTask, testTerminal, problemCollector);
        taskService.triggerStateChange({ kind: TaskEventKind.ProcessStarted });
        assertStatus(testTerminal.statusList, ACTIVE_TASK_STATUS);
        taskService.triggerStateChange({ kind: TaskEventKind.Inactive });
        assertStatus(testTerminal.statusList, SUCCEEDED_TASK_STATUS);
        taskService.triggerStateChange({ kind: TaskEventKind.ProcessStarted, runType: TaskRunType.SingleRun });
        assertStatus(testTerminal.statusList, ACTIVE_TASK_STATUS);
        taskService.triggerStateChange({ kind: TaskEventKind.Inactive });
        assertStatus(testTerminal.statusList, SUCCEEDED_TASK_STATUS);
    });
    test('Should drop status when a background task exits', () => {
        taskTerminalStatus.addTerminal(testTask, testTerminal, problemCollector);
        taskService.triggerStateChange({ kind: TaskEventKind.ProcessStarted, runType: TaskRunType.Background });
        assertStatus(testTerminal.statusList, ACTIVE_TASK_STATUS);
        taskService.triggerStateChange({ kind: TaskEventKind.Inactive });
        assertStatus(testTerminal.statusList, SUCCEEDED_TASK_STATUS);
        taskService.triggerStateChange({ kind: TaskEventKind.ProcessEnded, exitCode: 0 });
        ok(!testTerminal.statusList.statuses.includes(SUCCEEDED_TASK_STATUS), 'terminal should have dropped status');
    });
    test('Should add succeeded status when a non-background task exits', () => {
        taskTerminalStatus.addTerminal(testTask, testTerminal, problemCollector);
        taskService.triggerStateChange({ kind: TaskEventKind.ProcessStarted, runType: TaskRunType.SingleRun });
        assertStatus(testTerminal.statusList, ACTIVE_TASK_STATUS);
        taskService.triggerStateChange({ kind: TaskEventKind.Inactive });
        assertStatus(testTerminal.statusList, SUCCEEDED_TASK_STATUS);
        taskService.triggerStateChange({ kind: TaskEventKind.ProcessEnded, exitCode: 0 });
        assertStatus(testTerminal.statusList, SUCCEEDED_TASK_STATUS);
    });

    suite('background task markers', () => {
        async function createBackgroundTerminal(instanceId: number) {
            const disposables = store.add(new DisposableStore());
            const TerminalCtor = (
                await importAMDNodeModule<typeof import('@xterm/xterm')>('@xterm/xterm', 'lib/xterm.js')
            ).Terminal;
            const xterm = store.add(new TerminalCtor({ allowProposedApi: true, logger: TestXtermLogger }));
            const marks = store.add(new BufferMarkCapability(xterm));
            const collector = store.add(
                new WatchingProblemCollector(
                    [
                        {
                            owner: `task${instanceId}`,
                            applyTo: ApplyToKind.allDocuments,
                            fileLocation: FileLocationKind.Relative,
                            filePrefix: '/workspace',
                            pattern: { regexp: /^(.*):(\d+): (.*)$/, file: 1, line: 2, message: 3 },
                            watching: {
                                activeOnStart: false,
                                beginsPattern: { regexp: /^begin$/ },
                                endsPattern: { regexp: /^end$/ }
                            }
                        }
                    ],
                    store.add(new MarkerService()),
                    upcastPartial<IModelService>({
                        onModelAdded: Event.None,
                        onModelRemoved: Event.None,
                        getModels: () => []
                    })
                )
            );
            taskTerminalStatus.addTerminal(
                testTask,
                upcastPartial<ITerminalInstance>({
                    instanceId,
                    statusList: store.add(new TerminalStatusList(new TestConfigurationService())),
                    onDisposed: Event.None,
                    registerMarker: (offset) => xterm.registerMarker(offset),
                    addBufferMarker: (properties) => marks.addMark(properties)
                }),
                collector
            );
            const lineData = store.add(new LineDataEventAddon());
            xterm.loadAddon(lineData);
            store.add(lineData.onLineData((line) => collector.processLine(line)));
            return {
                xterm,
                marks,
                async write(data: string) {
                    const stateChanged = Event.toPromise(collector.onDidStateChange, disposables);
                    await writeP(xterm, data);
                    await stateChanged;
                }
            };
        }

        test('keeps error markers in their own terminal when background tasks overlap', async () => {
            const first = await createBackgroundTerminal(1);
            const second = await createBackgroundTerminal(2);

            await first.write('first prelude\r\nbegin\r\n');
            await second.write('second prelude\r\nmore output\r\nmore output\r\nbegin\r\n');
            await first.write('a.ts:1: first error\r\nend\r\n');
            await second.write('b.ts:1: second error\r\nend\r\n');

            deepStrictEqual(
                [
                    Array.from(first.marks.markers(), (marker) => marker.line),
                    Array.from(second.marks.markers(), (marker) => marker.line)
                ],
                [[2], [4]]
            );
        });

        test('a clean background task does not invalidate another terminal marker', async () => {
            const first = await createBackgroundTerminal(1);
            const second = await createBackgroundTerminal(2);

            await first.write('begin\r\n');
            await second.write('second prelude\r\nmore output\r\nbegin\r\n');
            await first.write('end\r\n');
            await second.write('b.ts:1: second error\r\nend\r\n');

            deepStrictEqual(
                {
                    firstMarkers: first.xterm.markers.map((marker) => marker.line),
                    secondMarks: Array.from(second.marks.markers(), (marker) => marker.line)
                },
                { firstMarkers: [], secondMarks: [3] }
            );
        });
    });
});

function assertStatus(actual: ITerminalStatusList, expected: ITerminalStatus): void {
    ok(actual.statuses.length === 1, '# of statuses');
    ok(actual.primary?.id === expected.id, 'ID');
    ok(actual.primary?.severity === expected.severity, 'Severity');
}
