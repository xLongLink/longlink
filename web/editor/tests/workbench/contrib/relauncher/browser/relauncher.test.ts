/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise, timeout } from '@vswork/core/common/async.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { URI } from '@vswork/core/common/uri.js';
import { runWithFakedTimers } from '@vswork/core/tests/common/timeTravelScheduler.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ConfigurationTarget } from '@vswork/platform/configuration/common/configuration.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { testWorkspace } from '@vswork/platform/tests/workspace/common/testWorkspace.js';
import {
    IUserDataSyncEnablementService,
    IUserDataSyncService,
    SyncStatus
} from '@vswork/platform/userDataSync/common/userDataSync.js';
import {
    IWorkspaceContextService,
    IWorkspaceFoldersChangeEvent,
    WorkbenchMode,
    WorkbenchState
} from '@vswork/platform/workspace/common/workspace.js';

import {
    SettingsChangeRelauncher,
    WorkspaceChangeExtHostRelauncher
} from '../../../../../../src/vs/workbench/contrib/relauncher/browser/relauncher.contribution.js';
import { IWorkbenchEnvironmentService } from '../../../../../../src/vs/workbench/services/environment/common/environmentService.js';
import { IExtensionService } from '../../../../../../src/vs/workbench/services/extensions/common/extensions.js';
import { IHostService } from '../../../../../../src/vs/workbench/services/host/browser/host.js';
import { IUserDataSyncWorkbenchService } from '../../../../../../src/vs/workbench/services/userDataSync/common/userDataSync.js';

suite('SettingsChangeRelauncher', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    let restartCount: number;
    let confirmResult: boolean;
    let confirmCount: number;

    function createRelauncher(initialConfiguration: Record<string, unknown>): TestConfigurationService {
        // `update()` reads `config.window.titleBarStyle` unconditionally on native, so
        // the `window` object must always be present on the configuration root.
        initialConfiguration.window ??= {};
        const configurationService = new TestConfigurationService(initialConfiguration);

        const hostService = {
            hasFocus: true,
            restart: () =>
                asPromise(() => {
                    restartCount++;
                })
        } as Partial<IHostService> as IHostService;
        const dialogService = {
            confirm: () =>
                asPromise(() => {
                    confirmCount++;
                    return { confirmed: confirmResult };
                })
        } as Partial<IDialogService> as IDialogService;
        const userDataSyncService = {
            status: SyncStatus.Idle
        } as Partial<IUserDataSyncService> as IUserDataSyncService;
        const userDataSyncEnablementService = {
            isEnabled: () => true
        } as Partial<IUserDataSyncEnablementService> as IUserDataSyncEnablementService;
        const userDataSyncWorkbenchService = {
            onDidTurnOnSync: Event.None
        } as Partial<IUserDataSyncWorkbenchService> as IUserDataSyncWorkbenchService;
        const productService = { nameLong: 'Test Product' } as Partial<IProductService> as IProductService;

        disposables.add(
            new SettingsChangeRelauncher(
                hostService,
                configurationService,
                userDataSyncService,
                userDataSyncEnablementService,
                userDataSyncWorkbenchService,
                productService,
                dialogService
            )
        );

        return configurationService;
    }

    function fireChange(
        configurationService: TestConfigurationService,
        key: string,
        source = ConfigurationTarget.USER
    ): void {
        configurationService.onDidChangeConfigurationEmitter.fire({
            source,
            affectedKeys: new Set([key]),
            change: { keys: [key], overrides: [] },
            affectsConfiguration: (configuration: string) => configuration === key
        });
    }

    async function changeSetting<T extends Record<string, unknown>>(
        key: string,
        createConfiguration: () => T,
        applyChange: (configuration: T) => void,
        source = ConfigurationTarget.USER
    ): Promise<void> {
        const configuration = createConfiguration();
        const configurationService = createRelauncher(configuration);

        applyChange(configuration);
        fireChange(configurationService, key, source);
        await Promise.resolve();
    }

    setup(() => {
        restartCount = 0;
        confirmCount = 0;
        confirmResult = false;
    });

    test('does not prompt to restart when chat.viewSessions.sessionsList.enabled is turned on or off, which applies live', async () => {
        confirmResult = true;
        await changeSetting(
            'chat.viewSessions.sessionsList.enabled',
            () => ({ chat: { viewSessions: { sessionsList: { enabled: false } } } }),
            (c) => (c.chat.viewSessions.sessionsList.enabled = true)
        );
        const turnedOn = { confirmCount, restartCount };
        await changeSetting(
            'chat.viewSessions.sessionsList.enabled',
            () => ({ chat: { viewSessions: { sessionsList: { enabled: true } } } }),
            (c) => (c.chat.viewSessions.sessionsList.enabled = false)
        );

        assert.deepStrictEqual(
            { turnedOn, turnedOff: { confirmCount, restartCount } },
            { turnedOn: { confirmCount: 0, restartCount: 0 }, turnedOff: { confirmCount: 0, restartCount: 0 } }
        );
    });

    test('does not restart when the confirmation is declined', async () => {
        confirmResult = false;
        await changeSetting(
            'telemetry.feedback.enabled',
            () => ({ telemetry: { feedback: { enabled: true } } }),
            (c) => (c.telemetry.feedback.enabled = false)
        );

        assert.strictEqual(confirmCount, 1, 'should prompt to restart');
        assert.strictEqual(restartCount, 0, 'should not restart when declined');
    });

    test('does not prompt when only the default value changes', async () => {
        confirmResult = true;
        await changeSetting(
            'telemetry.feedback.enabled',
            () => ({ telemetry: { feedback: { enabled: true } } }),
            (c) => (c.telemetry.feedback.enabled = false),
            ConfigurationTarget.DEFAULT
        );

        assert.strictEqual(confirmCount, 0, 'should not prompt for default changes');
        assert.strictEqual(restartCount, 0);
    });
});

suite('WorkspaceChangeExtHostRelauncher', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    async function createRelauncher() {
        const state = {
            mode: WorkbenchMode.Editor,
            workbenchState: WorkbenchState.WORKSPACE,
            workspace: testWorkspace(URI.file('/first')),
            restarts: 0
        };
        const foldersChanged = store.add(new Emitter<IWorkspaceFoldersChangeEvent>());
        const workbenchStateChanged = store.add(new Emitter<WorkbenchState>());
        const contextService = {
            getCompleteWorkspace: () => asPromise(() => state.workspace),
            getWorkspace: () => state.workspace,
            getWorkbenchState: () => state.workbenchState,
            getWorkbenchMode: () => state.mode,
            onDidChangeWorkbenchState: workbenchStateChanged.event,
            onDidChangeWorkspaceFolders: foldersChanged.event
        } as Partial<IWorkspaceContextService> as IWorkspaceContextService;
        const hostService = {
            reload: () =>
                asPromise(() => {
                    state.restarts++;
                })
        } as Partial<IHostService> as IHostService;
        const environmentService = {
            remoteAuthority: 'test'
        } as Partial<IWorkbenchEnvironmentService> as IWorkbenchEnvironmentService;
        store.add(
            new WorkspaceChangeExtHostRelauncher(
                contextService,
                {} as IExtensionService,
                hostService,
                environmentService
            )
        );
        await timeout(0);
        const changeFolder = async (
            path: string | undefined,
            mode: WorkbenchMode,
            workbenchState = WorkbenchState.WORKSPACE
        ) => {
            state.mode = mode;
            state.workbenchState = workbenchState;
            state.workspace = path ? testWorkspace(URI.file(path)) : testWorkspace();
            foldersChanged.fire({ added: [], removed: [], changed: [] });
            await timeout(20);
            return state.restarts;
        };
        return { state, changeFolder, foldersChanged };
    }

    test('preserves the editor folder through Agents mode and restarts only for a real editor folder change', () =>
        runWithFakedTimers({ useFakeTimers: true }, async () => {
            const { changeFolder } = await createRelauncher();
            const entering = await changeFolder('/session-one', WorkbenchMode.Agents);
            const switching = await changeFolder('/session-two', WorkbenchMode.Agents);
            const leaving = await changeFolder('/first', WorkbenchMode.Editor);
            const editorChange = await changeFolder('/second', WorkbenchMode.Editor);
            const leavingEmpty = await changeFolder(undefined, WorkbenchMode.Editor, WorkbenchState.EMPTY);
            assert.deepStrictEqual(
                { entering, switching, leaving, editorChange, leavingEmpty },
                { entering: 0, switching: 0, leaving: 0, editorChange: 1, leavingEmpty: 1 }
            );
        }));

    test('does not run an already scheduled restart after entering Agents mode', () =>
        runWithFakedTimers({ useFakeTimers: true }, async () => {
            const { state, foldersChanged } = await createRelauncher();
            state.workspace = testWorkspace(URI.file('/second'));
            foldersChanged.fire({ added: [], removed: [], changed: [] });
            state.mode = WorkbenchMode.Agents;
            await timeout(20);
            assert.strictEqual(state.restarts, 0);
        }));
});
