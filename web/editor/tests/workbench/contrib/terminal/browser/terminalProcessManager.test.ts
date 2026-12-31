/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { deepStrictEqual, ok, strictEqual } from 'assert';

import { asPromise, DeferredPromise, timeout } from '@vswork/core/common/async.js';
import { encodeHex, VSBuffer } from '@vswork/core/common/buffer.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Schemas } from '@vswork/core/common/network.js';
import { getCaseInsensitive } from '@vswork/core/common/objects.js';
import { type IProcessEnvironment, isWindows, OperatingSystem } from '@vswork/core/common/platform.js';
import { hasKey } from '@vswork/core/common/types.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import {
    type IConfigurationChangeEvent,
    IConfigurationService
} from '@vswork/platform/configuration/common/configuration.js';
import { IRemoteAgentEnvironment } from '@vswork/platform/remote/common/remoteAgentEnvironment.js';
import {
    EnvironmentVariableMutatorType,
    type IEnvironmentVariableCollection
} from '@vswork/platform/terminal/common/environmentVariable.js';
import {
    type IProcessPropertyMap,
    type IProcessReadyEvent,
    type IShellLaunchConfig,
    type ITerminalBackend,
    ITerminalChildProcess,
    type ITerminalProcessOptions,
    ProcessPropertyType,
    TitleEventSource
} from '@vswork/platform/terminal/common/terminal.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { IWorkspaceTrustManagementService } from '@vswork/platform/workspace/common/workspaceTrust.js';

import { RemotePty } from '../../../../../../src/vs/workbench/contrib/terminal/browser/remotePty.js';
import { ITerminalInstanceService, ITerminalService } from '../../../../../../src/vs/workbench/contrib/terminal/browser/terminal.js';
import { TerminalProcessManager } from '../../../../../../src/vs/workbench/contrib/terminal/browser/terminalProcessManager.js';
import { IEnvironmentVariableService } from '../../../../../../src/vs/workbench/contrib/terminal/common/environmentVariable.js';
import { RemoteTerminalChannelClient } from '../../../../../../src/vs/workbench/contrib/terminal/common/remote/remoteTerminalChannel.js';
import { IHostService } from '../../../../../../src/vs/workbench/services/host/browser/host.js';
import { IRemoteAgentService } from '../../../../../../src/vs/workbench/services/remote/common/remoteAgentService.js';
import { workbenchInstantiationService } from '../../../browser/workbenchTestServices.js';

function listenerCount(emitter: Emitter<unknown>): number {
    return (emitter as unknown as { _size: number })._size ?? 0;
}

class TestTerminalChildProcess implements ITerminalChildProcess {
    id: number = 0;
    readonly calls: string[] = [];
    private readonly _onProcessReady = new Emitter<IProcessReadyEvent>();
    get capabilities() {
        return [];
    }
    constructor(readonly shouldPersist: boolean) {}
    fireReady(pid: number): void {
        this._onProcessReady.fire({ pid, cwd: '', windowsPty: undefined });
    }
    updateProperty<T extends ProcessPropertyType>(_property: T, _value: IProcessPropertyMap[T]): Promise<void> {
        throw new Error('Method not implemented.');
    }

    onDidChangeProperty = Event.None;
    onProcessData = Event.None;
    onProcessExit = Event.None;
    onProcessReady = this._onProcessReady.event;
    onProcessTitleChanged = Event.None;
    onProcessShellTypeChanged = Event.None;
    start(): Promise<undefined> {
        return asPromise(() => {
            this.calls.push('start');
            return undefined;
        });
    }
    shutdown(_immediate: boolean): void {}
    input(_data: string): void {}
    sendSignal(_signal: string): void {}
    resize(_cols: number, _rows: number): void {}
    clearBuffer(): void {}
    setParentWindow(handle: VSBuffer): void {
        this.calls.push(`setParentWindow ${encodeHex(handle)}`);
    }
    acknowledgeDataEvent(_charCount: number): void {}
    async setUnicodeVersion(_version: '6' | '11'): Promise<void> {}
    getInitialCwd(): Promise<string> {
        return Promise.resolve('');
    }
    getCwd(): Promise<string> {
        return Promise.resolve('');
    }
    async processBinary(_data: string): Promise<void> {}
    refreshProperty<T extends ProcessPropertyType>(property: T): Promise<IProcessPropertyMap[T]> {
        const properties: Partial<IProcessPropertyMap> = { cwd: '', initialCwd: '' };
        const value = properties[property];
        if (value === undefined) {
            throw new Error(`Unexpected property: ${property}`);
        }
        return Promise.resolve(value);
    }
}

class TestTerminalInstanceService implements Partial<ITerminalInstanceService> {
    readonly ptyHostRestartEmitter = new Emitter<void>();
    readonly revivedAttachArgs: [id: number, pid: number][] = [];
    readonly createdProcesses: TestTerminalChildProcess[] = [];
    readonly createProcessRequests: { env: IProcessEnvironment; options: ITerminalProcessOptions }[] = [];
    refuseRevivedAttach = false;
    getBackend() {
        return asPromise(() => {
            return {
                onPtyHostExit: Event.None,
                onPtyHostUnresponsive: Event.None,
                onPtyHostResponsive: Event.None,
                onPtyHostRestart: this.ptyHostRestartEmitter.event,
                onDidMoveWindowInstance: Event.None,
                onDidRequestDetach: Event.None,
                createProcess: (
                    shellLaunchConfig: IShellLaunchConfig,
                    cwd: string,
                    cols: number,
                    rows: number,
                    unicodeVersion: '6' | '11',
                    env: IProcessEnvironment,
                    options: ITerminalProcessOptions,
                    shouldPersist: boolean
                ) => {
                    this.createProcessRequests.push({ env: { ...env }, options });
                    const childProcess = new TestTerminalChildProcess(shouldPersist);
                    childProcess.id = this.createdProcesses.push(childProcess);
                    return childProcess;
                },
                attachToRevivedProcess: (id: number, pid: number) =>
                    asPromise(() => {
                        this.revivedAttachArgs.push([id, pid]);
                        return this.refuseRevivedAttach ? undefined : new TestTerminalChildProcess(true);
                    }),
                getLatency: () => Promise.resolve([]),
                getShellEnvironment: () => Promise.resolve({})
            } as unknown as ITerminalBackend;
        });
    }
}

suite('Workbench - TerminalProcessManager', () => {
    let manager: TerminalProcessManager;
    let terminalInstanceService: TestTerminalInstanceService;
    let environmentVariableService: IEnvironmentVariableService;
    let instantiationService: ReturnType<typeof workbenchInstantiationService>;

    const store = ensureNoDisposablesAreLeakedInTestSuite();

    setup(async () => {
        instantiationService = workbenchInstantiationService(undefined, store);
        const configurationService = instantiationService.get(IConfigurationService) as TestConfigurationService;
        await configurationService.setUserConfiguration('editor', { fontFamily: 'foo' });
        await configurationService.setUserConfiguration('terminal', {
            integrated: { fontFamily: 'bar', enablePersistentSessions: true, shellIntegration: { enabled: false } }
        });
        configurationService.onDidChangeConfigurationEmitter.fire({
            affectsConfiguration: () => true
        } satisfies Partial<IConfigurationChangeEvent> as unknown as IConfigurationChangeEvent);
        terminalInstanceService = new TestTerminalInstanceService();
        store.add(terminalInstanceService.ptyHostRestartEmitter);
        instantiationService.stub(ITerminalInstanceService, terminalInstanceService);
        instantiationService.stub(ITerminalService, { setNextCommandId: async () => {} } as Partial<ITerminalService>);
        environmentVariableService = instantiationService.get(IEnvironmentVariableService);

        manager = store.add(
            instantiationService.createInstance(TerminalProcessManager, 1, undefined, undefined, undefined)
        );
    });

    interface IEnvironmentVariableCollectionWithProducer extends IEnvironmentVariableCollection {
        readonly remoteAuthority?: string | null;
    }

    function setCollection(extensionIdentifier: string, collection: IEnvironmentVariableCollectionWithProducer): void {
        environmentVariableService.set(extensionIdentifier, collection);
    }

    function serializedVariables(options: ITerminalProcessOptions): string[] {
        return (
            options.environmentVariableCollections?.flatMap(([, collection]) =>
                collection.map(([, mutator]) => mutator.variable)
            ) ?? []
        );
    }

    for (const remote of [false, true]) {
        test(`revalidates task trust after ${remote ? 'remote' : 'local'} environment preparation without restricting ordinary terminals`, async () => {
            const trust = instantiationService.get(IWorkspaceTrustManagementService);
            const entered = new DeferredPromise<void>();
            const pending = new DeferredPromise<void>();
            const backend = await terminalInstanceService.getBackend();
            backend.getShellEnvironment = async () => {
                await entered.complete();
                await pending.p;
                return {};
            };
            instantiationService.stub(ITerminalInstanceService, { getBackend: () => Promise.resolve(backend) });
            if (remote) {
                instantiationService.stub(IRemoteAgentService, {
                    getEnvironment: () =>
                        asPromise(() =>
                            upcastPartial<IRemoteAgentEnvironment>({
                                os: OperatingSystem.Linux,
                                userHome: URI.file('/home/test')
                            })
                        )
                });
            }
            const taskManager = store.add(
                instantiationService.createInstance(
                    TerminalProcessManager,
                    2,
                    remote
                        ? URI.from({ scheme: Schemas.vscodeRemote, authority: 'test-remote', path: '/workspace' })
                        : undefined,
                    undefined,
                    undefined
                )
            );
            const execution = taskManager.createProcess({ type: 'Task', isFeatureTerminal: true }, 80, 24, false);
            await entered.p;
            await trust.setWorkspaceTrust(false);
            await pending.complete();
            const result = await execution;
            ok(
                result && hasKey(result, { message: true }) && result.message.includes('workspace is no longer trusted')
            );
            const taskLaunches = terminalInstanceService.createdProcesses.length;
            await taskManager.createProcess({}, 80, 24, false);
            deepStrictEqual(
                { taskLaunches, ordinaryLaunches: terminalInstanceService.createdProcesses.length },
                { taskLaunches: 0, ordinaryLaunches: 1 }
            );
        });
    }

    test('shuts down an unstarted task process when trust is revoked while the backend prepares it', async () => {
        const trust = instantiationService.get(IWorkspaceTrustManagementService);
        const entered = new DeferredPromise<void>();
        const pending = new DeferredPromise<void>();
        const backend = await terminalInstanceService.getBackend();
        const createProcess = backend.createProcess.bind(backend);
        backend.createProcess = async (...args) => {
            const child = await createProcess(...args);
            await entered.complete();
            await pending.p;
            return child;
        };
        instantiationService.stub(ITerminalInstanceService, { getBackend: () => Promise.resolve(backend) });
        const taskManager = store.add(
            instantiationService.createInstance(TerminalProcessManager, 2, undefined, undefined, undefined)
        );
        const execution = taskManager.createProcess({ type: 'Task', isFeatureTerminal: true }, 80, 24, false);
        await entered.p;
        const child = terminalInstanceService.createdProcesses[0];
        const shutdownCalls: boolean[] = [];
        child.shutdown = (immediate) => shutdownCalls.push(immediate);
        await trust.setWorkspaceTrust(false);
        await pending.complete();
        const result = await execution;
        deepStrictEqual(
            {
                cancelled:
                    result &&
                    hasKey(result, { message: true }) &&
                    result.message.includes('workspace is no longer trusted'),
                startCalls: child.calls.filter((call) => call === 'start'),
                shutdownCalls
            },
            { cancelled: true, startCalls: [], shutdownCalls: [false] }
        );
    });

    for (const remote of [false, true]) {
        for (const attachment of ['new', 'live', 'live with revival lookup', 'revived', 'unstarted'] as const) {
            for (const cancellation of ['trust', 'disposal'] as const) {
                test(`releases a ${remote ? 'remote' : 'local'} ${attachment} process safely after ${cancellation}`, async () => {
                    const trust = instantiationService.get(IWorkspaceTrustManagementService);
                    const entered = new DeferredPromise<void>();
                    const pending = new DeferredPromise<void>();
                    const calls: string[] = [];
                    const allocations = new Set([1]);
                    const isLiveAttachment = attachment === 'live' || attachment === 'live with revival lookup';
                    const channel = new (class extends mock<RemoteTerminalChannelClient>() {
                        override start() {
                            return asPromise(() => {
                                calls.push('start');
                                return undefined;
                            });
                        }
                        override shutdown(id: number, immediate: boolean) {
                            return asPromise(() => {
                                calls.push(`shutdown ${immediate}`);
                                allocations.delete(id);
                            });
                        }
                        override detachFromProcess() {
                            return asPromise(() => {
                                calls.push('detach');
                            });
                        }
                    })();
                    const child = remote
                        ? store.add(instantiationService.createInstance(RemotePty, 1, true, channel))
                        : Object.assign(new TestTerminalChildProcess(true), {
                              isRevived: attachment === 'revived',
                              detach() {
                                  return asPromise(() => {
                                      calls.push('detach');
                                  });
                              },
                              shutdown(immediate: boolean) {
                                  calls.push(`shutdown ${immediate}`);
                                  allocations.delete(1);
                              },
                              start() {
                                  return asPromise(() => {
                                      calls.push('start');
                                      return undefined;
                                  });
                              }
                          });
                    const backend = await terminalInstanceService.getBackend();
                    const attach = async () => {
                        await entered.complete();
                        await pending.p;
                        return child;
                    };
                    backend.attachToProcess = attach;
                    backend.attachToRevivedProcess = attach;
                    backend.createProcess = attach;
                    instantiationService.stub(ITerminalInstanceService, { getBackend: () => Promise.resolve(backend) });
                    if (remote) {
                        instantiationService.stub(IRemoteAgentService, {
                            getEnvironment: () =>
                                asPromise(() =>
                                    upcastPartial<IRemoteAgentEnvironment>({
                                        os: OperatingSystem.Linux,
                                        userHome: URI.file('/home/test')
                                    })
                                )
                        });
                    }
                    const taskManager = store.add(
                        instantiationService.createInstance(
                            TerminalProcessManager,
                            2,
                            remote
                                ? URI.from({
                                      scheme: Schemas.vscodeRemote,
                                      authority: 'test-remote',
                                      path: '/workspace'
                                  })
                                : undefined,
                            undefined,
                            undefined
                        )
                    );
                    const execution = taskManager.createProcess(
                        {
                            type: 'Task',
                            attachPersistentProcess:
                                attachment === 'new'
                                    ? undefined
                                    : {
                                          id: 1,
                                          pid:
                                              attachment === 'unstarted' || (remote && attachment === 'revived')
                                                  ? -1
                                                  : 123,
                                          findRevivedId:
                                              attachment === 'revived' || attachment === 'live with revival lookup',
                                          title: 'task',
                                          titleSource: TitleEventSource.Process,
                                          cwd: '',
                                          shellIntegrationNonce: ''
                                      }
                        },
                        80,
                        24,
                        false
                    );
                    await entered.p;
                    if (cancellation === 'trust') {
                        await trust.setWorkspaceTrust(false);
                    } else {
                        taskManager.dispose();
                    }
                    await pending.complete();
                    const result = await execution;
                    taskManager.dispose();
                    deepStrictEqual(
                        {
                            cancelled: !!(
                                result &&
                                hasKey(result, { message: true }) &&
                                result.message.includes('workspace is no longer trusted')
                            ),
                            calls,
                            allocations: [...allocations]
                        },
                        {
                            cancelled: cancellation === 'trust',
                            calls: [isLiveAttachment ? 'detach' : `shutdown ${remote}`],
                            allocations: isLiveAttachment ? [1] : []
                        }
                    );
                });
            }
        }
    }

    test('does not start a custom task terminal after trust is revoked', async () => {
        const trust = instantiationService.get(IWorkspaceTrustManagementService);
        const child = new TestTerminalChildProcess(false);
        const trustChanges: Promise<void>[] = [];
        const result = await manager.createProcess(
            {
                type: 'Task',
                customPtyImplementation: () => {
                    trustChanges.push(trust.setWorkspaceTrust(false));
                    return child;
                }
            },
            80,
            24,
            false
        );
        await Promise.all(trustChanges);
        deepStrictEqual(
            {
                cancelled:
                    result &&
                    hasKey(result, { message: true }) &&
                    result.message.includes('workspace is no longer trusted'),
                startCalls: child.calls.filter((call) => call === 'start')
            },
            { cancelled: true, startCalls: [] }
        );
    });

    test('does not apply or serialize PATH from a different terminal host while retaining non-PATH variables', async () => {
        setCollection('foreign.extension', {
            remoteAuthority: 'ssh-remote+foreign-host',
            map: new Map([
                [
                    'foreign-path',
                    { variable: 'PATH', value: ':/foreign/bin', type: EnvironmentVariableMutatorType.Append }
                ],
                [
                    'shared-value',
                    { variable: 'SHARED_VALUE', value: 'available', type: EnvironmentVariableMutatorType.Replace }
                ]
            ])
        });
        setCollection('local.extension', {
            remoteAuthority: null,
            map: new Map([
                ['local-path', { variable: 'PATH', value: ':/local/bin', type: EnvironmentVariableMutatorType.Append }]
            ])
        });

        await manager.createProcess({}, 80, 24, false);

        const request = terminalInstanceService.createProcessRequests.at(-1)!;
        const path = request.env.PATH ?? getCaseInsensitive(request.env, 'PATH');
        ok(typeof path === 'string');
        strictEqual(path.includes('/foreign/bin'), false);
        strictEqual(path.includes('/local/bin'), true);
        strictEqual(request.env.SHARED_VALUE, 'available');
        deepStrictEqual(serializedVariables(request.options), ['SHARED_VALUE', 'PATH']);
    });

    test('does not carry a historical collection into a strict-environment launch', async () => {
        const historicalManager = store.add(
            instantiationService.createInstance(
                TerminalProcessManager,
                2,
                undefined,
                new Map([
                    [
                        'historical.extension',
                        {
                            map: new Map([
                                [
                                    'historical-path',
                                    {
                                        variable: 'PATH',
                                        value: ':/historical/bin',
                                        type: EnvironmentVariableMutatorType.Append
                                    }
                                ]
                            ])
                        }
                    ]
                ]),
                undefined
            )
        );
        const environmentInfoChanges: (typeof historicalManager.environmentVariableInfo)[] = [];
        store.add(historicalManager.onEnvironmentVariableInfoChanged((info) => environmentInfoChanges.push(info)));

        await historicalManager.createProcess({ strictEnv: true, env: { PATH: '/strict/bin' } }, 80, 24, false);

        const request = terminalInstanceService.createProcessRequests.at(-1)!;
        strictEqual(request.env.PATH, '/strict/bin');
        strictEqual(request.options.environmentVariableCollections, undefined);
        strictEqual(historicalManager.environmentVariableInfo, undefined);
        deepStrictEqual(environmentInfoChanges, [undefined]);
    });

    test('clears historical PATH status when attachment falls back to a fresh launch with no eligible collection', async () => {
        const historicalManager = store.add(
            instantiationService.createInstance(
                TerminalProcessManager,
                3,
                undefined,
                new Map([
                    [
                        'historical.extension',
                        {
                            map: new Map([
                                [
                                    'historical-path',
                                    {
                                        variable: 'PATH',
                                        value: ':/historical/bin',
                                        type: EnvironmentVariableMutatorType.Append
                                    }
                                ]
                            ])
                        }
                    ]
                ]),
                undefined
            )
        );
        terminalInstanceService.refuseRevivedAttach = true;
        const environmentInfoChanges: (typeof historicalManager.environmentVariableInfo)[] = [];
        store.add(historicalManager.onEnvironmentVariableInfoChanged((info) => environmentInfoChanges.push(info)));

        await historicalManager.createProcess(
            {
                attachPersistentProcess: {
                    id: 21,
                    pid: 72265,
                    findRevivedId: true,
                    title: 'zsh',
                    titleSource: TitleEventSource.Process,
                    cwd: '',
                    shellIntegrationNonce: ''
                }
            },
            80,
            24,
            false
        );

        strictEqual(historicalManager.environmentVariableInfo, undefined);
        deepStrictEqual(environmentInfoChanges, [undefined]);
    });

    test('ignores collection changes that affect only another terminal host', async () => {
        setCollection('foreign.extension', {
            remoteAuthority: 'ssh-remote+foreign-host',
            map: new Map([
                [
                    'foreign-path',
                    { variable: 'PATH', value: ':/foreign/bin', type: EnvironmentVariableMutatorType.Append }
                ]
            ])
        });
        await manager.createProcess({}, 80, 24, false);

        const changeCollectionsEmitter = (
            environmentVariableService as unknown as { _onDidChangeCollections: Emitter<unknown> }
        )._onDidChangeCollections;
        changeCollectionsEmitter.fire(environmentVariableService.mergedCollection);

        strictEqual(manager.environmentVariableInfo, undefined);
    });

    for (const os of [OperatingSystem.Windows, OperatingSystem.Linux, OperatingSystem.Macintosh]) {
        test(`uses remote OS ${os} and case-insensitive authority for process options and updates`, async () => {
            instantiationService.stub(IRemoteAgentService, {
                getEnvironment: () =>
                    asPromise(() => upcastPartial<IRemoteAgentEnvironment>({ os, userHome: URI.file('/home/test') }))
            });
            setCollection('remote.extension', {
                remoteAuthority: 'wsl+ubuntu',
                map: new Map([
                    ['PATH', { variable: 'PATH', value: '/tools:', type: EnvironmentVariableMutatorType.Prepend }]
                ])
            });
            setCollection('local.extension', {
                remoteAuthority: null,
                map: new Map(
                    ['Path', 'path'].map((variable) => [
                        variable,
                        { variable, value: 'value', type: EnvironmentVariableMutatorType.Replace }
                    ])
                )
            });
            const remoteManager = store.add(
                instantiationService.createInstance(
                    TerminalProcessManager,
                    3,
                    URI.from({ scheme: Schemas.vscodeRemote, authority: 'wsl+Ubuntu', path: '/workspace' }),
                    undefined,
                    undefined
                )
            );
            await remoteManager.createProcess({}, 80, 24, false);
            const variables = serializedVariables(terminalInstanceService.createProcessRequests.at(-1)!.options);
            const beforeUpdate = remoteManager.environmentVariableInfo?.requiresAction;

            const changed = Event.toPromise(environmentVariableService.onDidChangeCollections);
            setCollection('remote.extension', {
                remoteAuthority: 'WSL+UBUNTU',
                map: new Map([
                    ['PATH', { variable: 'PATH', value: '/updated:', type: EnvironmentVariableMutatorType.Prepend }]
                ])
            });
            await changed;

            deepStrictEqual(
                { variables, beforeUpdate, afterUpdate: remoteManager.environmentVariableInfo?.requiresAction },
                {
                    variables: os === OperatingSystem.Windows ? ['PATH'] : ['PATH', 'Path', 'path'],
                    beforeUpdate: false,
                    afterUpdate: true
                }
            );
        });
    }

    test('does not accumulate environment variable collection listeners when relaunching', async () => {
        const changeCollectionsEmitter = (
            environmentVariableService as unknown as { _onDidChangeCollections: Emitter<unknown> }
        )._onDidChangeCollections;
        const initialListenerCount = listenerCount(changeCollectionsEmitter);

        await manager.createProcess({}, 80, 24, false);
        strictEqual(listenerCount(changeCollectionsEmitter), initialListenerCount + 1);

        for (let i = 0; i < 3; i++) {
            await manager.relaunch({}, 80, 24, false);
            strictEqual(listenerCount(changeCollectionsEmitter), initialListenerCount + 1);
        }
    });

    test('relaunch does not report the previous shell pid for the new process before it is ready', async () => {
        await manager.createProcess({}, 80, 24, false);
        terminalInstanceService.createdProcesses[0].fireReady(1001);
        const beforeRelaunch = { id: manager.persistentProcessId, pid: manager.shellProcessId };

        await manager.relaunch({}, 80, 24, false);
        const whileStarting = { id: manager.persistentProcessId, pid: manager.shellProcessId };

        terminalInstanceService.createdProcesses[1].fireReady(2002);
        const afterReady = { id: manager.persistentProcessId, pid: manager.shellProcessId };

        deepStrictEqual(
            { beforeRelaunch, whileStarting, afterReady },
            {
                beforeRelaunch: { id: 1, pid: 1001 },
                whileStarting: { id: 2, pid: undefined },
                afterReady: { id: 2, pid: 2002 }
            }
        );
    });

    suite('process persistence', () => {
        suite('local', () => {
            test('regular terminal should persist', async () => {
                const p = await manager.createProcess({}, 1, 1, false);
                strictEqual(p, undefined);
                strictEqual(manager.shouldPersist, true);
            });
            test('task terminal should not persist', async () => {
                const p = await manager.createProcess({ isFeatureTerminal: true }, 1, 1, false);
                strictEqual(p, undefined);
                strictEqual(manager.shouldPersist, false);
            });
            test('restored terminal reattaches with the pid it was saved with', async () => {
                await manager.createProcess(
                    {
                        attachPersistentProcess: {
                            id: 21,
                            pid: 72265,
                            findRevivedId: true,
                            title: 'zsh',
                            titleSource: TitleEventSource.Process,
                            cwd: '',
                            shellIntegrationNonce: ''
                        }
                    },
                    1,
                    1,
                    false
                );
                deepStrictEqual(terminalInstanceService.revivedAttachArgs, [[21, 72265]]);
            });
            test('restored terminal starts a new process when reattaching is refused', async () => {
                terminalInstanceService.refuseRevivedAttach = true;
                await manager.createProcess(
                    {
                        attachPersistentProcess: {
                            id: 21,
                            pid: 72265,
                            findRevivedId: true,
                            title: 'zsh',
                            titleSource: TitleEventSource.Process,
                            cwd: '',
                            shellIntegrationNonce: ''
                        }
                    },
                    1,
                    1,
                    false
                );
                deepStrictEqual(
                    {
                        revivedAttachArgs: terminalInstanceService.revivedAttachArgs,
                        persistentProcessId: manager.persistentProcessId
                    },
                    { revivedAttachArgs: [[21, 72265]], persistentProcessId: 1 }
                );
            });
        });
        suite('remote', () => {
            const remoteCwd = URI.from({ scheme: Schemas.vscodeRemote, path: 'test/cwd' });

            test('regular terminal should persist', async () => {
                const p = await manager.createProcess({ cwd: remoteCwd }, 1, 1, false);
                strictEqual(p, undefined);
                strictEqual(manager.shouldPersist, true);
            });
            test('task terminal should not persist', async () => {
                const p = await manager.createProcess({ isFeatureTerminal: true, cwd: remoteCwd }, 1, 1, false);
                strictEqual(p, undefined);
                strictEqual(manager.shouldPersist, false);
            });
        });
    });

    suite('pty host restart', () => {
        async function fireRestartAndCaptureData(os: OperatingSystem, rows: number): Promise<string> {
            await manager.createProcess({}, 80, rows, false);
            manager.os = os;
            let captured: string | undefined;
            store.add(manager.onProcessData((e) => (captured = e.data)));
            terminalInstanceService.ptyHostRestartEmitter.fire();
            return captured!;
        }

        test('appends viewport-clearing newlines and ESC[H on Windows', async () => {
            const data = await fireRestartAndCaptureData(OperatingSystem.Windows, 24);
            deepStrictEqual(
                { endsWithViewportClear: data.endsWith('\r\n'.repeat(23) + '\x1b[H') },
                { endsWithViewportClear: true }
            );
        });

        test('does not append viewport-clearing sequence on non-Windows', async () => {
            const data = await fireRestartAndCaptureData(OperatingSystem.Linux, 24);
            deepStrictEqual({ containsCursorHome: data.includes('\x1b[H') }, { containsCursorHome: false });
        });

        test('does not append viewport-clearing sequence on Windows when rows is 0', async () => {
            const data = await fireRestartAndCaptureData(OperatingSystem.Windows, 0);
            deepStrictEqual({ containsCursorHome: data.includes('\x1b[H') }, { containsCursorHome: false });
        });
    });

    suite('parent window', () => {
        function windowHandle(low: number, high: number = 0): VSBuffer {
            const handle = VSBuffer.alloc(8);
            handle.writeUInt32LE(low, 0);
            handle.writeUInt32LE(high, 4);
            return handle;
        }

        function sent(windowId: number): string {
            return `setParentWindow ${encodeHex(windowHandle(windowId))}`;
        }

        async function setReparentConsoleWindow(enabled: boolean): Promise<void> {
            const configurationService = instantiationService.get(IConfigurationService) as TestConfigurationService;
            const terminalConfig = configurationService.getValue<{ integrated?: object } | undefined>('terminal');
            await configurationService.setUserConfiguration('terminal', {
                integrated: { ...terminalConfig?.integrated, windowsReparentConsoleWindow: enabled }
            });
            configurationService.onDidChangeConfigurationEmitter.fire({
                affectsConfiguration: () => true
            } satisfies Partial<IConfigurationChangeEvent> as unknown as IConfigurationChangeEvent);
        }

        setup(async () => {
            await setReparentConsoleWindow(true);
            instantiationService.stub(IHostService, 'getNativeWindowHandle', (windowId: number) =>
                asPromise(() => windowHandle(windowId))
            );
        });

        test('sets the parent window before the process starts', async () => {
            await manager.setParentWindow(4);
            await manager.createProcess({}, 80, 24, false);
            deepStrictEqual(
                terminalInstanceService.createdProcesses.map((p) => p.calls),
                [isWindows ? [sent(4), 'start'] : ['start']]
            );
        });

        test('updates the parent window only when the terminal moves to another window', async () => {
            await manager.setParentWindow(4);
            await manager.createProcess({}, 80, 24, false);
            await manager.setParentWindow(4);
            await manager.setParentWindow(5);
            deepStrictEqual(
                terminalInstanceService.createdProcesses.map((p) => p.calls),
                [isWindows ? [sent(4), 'start', sent(5)] : ['start']]
            );
        });

        test('waits for the latest window before starting when the terminal moves during startup', async () => {
            await manager.setParentWindow(4);
            const entered = new DeferredPromise<void>();
            const previous = new DeferredPromise<VSBuffer>();
            const latest = new DeferredPromise<VSBuffer>();
            instantiationService.stub(IHostService, 'getNativeWindowHandle', (windowId: number) => {
                if (windowId === 4) {
                    void entered.complete();
                    return previous.p;
                }
                return latest.p;
            });
            const created = manager.createProcess({}, 80, 24, false);
            if (isWindows) {
                await entered.p;
            }
            const moved = manager.setParentWindow(5);
            await previous.complete(windowHandle(4));
            await timeout(0);
            ok(
                !isWindows || terminalInstanceService.createdProcesses.every((p) => !p.calls.includes('start')),
                'must not start before the latest window handle is known'
            );
            await latest.complete(windowHandle(5));
            await Promise.all([created, moved]);
            deepStrictEqual(
                terminalInstanceService.createdProcesses.map((p) => p.calls),
                [isWindows ? [sent(5), 'start'] : ['start']]
            );
        });

        test('passes all bytes of the window handle through unchanged', async () => {
            instantiationService.stub(IHostService, 'getNativeWindowHandle', () =>
                asPromise(() => windowHandle(0x80001234, 0x00000001))
            );
            await manager.setParentWindow(4);
            await manager.createProcess({}, 80, 24, false);
            deepStrictEqual(
                terminalInstanceService.createdProcesses.map((p) => p.calls),
                [isWindows ? ['setParentWindow 3412008001000000', 'start'] : ['start']]
            );
        });

        test('does nothing when the setting is disabled', async () => {
            await setReparentConsoleWindow(false);
            await manager.setParentWindow(4);
            await manager.createProcess({}, 80, 24, false);
            deepStrictEqual(
                terminalInstanceService.createdProcesses.map((p) => p.calls),
                [['start']]
            );
        });

        test('does not set the parent window of a process relaunched after the setting is disabled', async () => {
            await manager.setParentWindow(4);
            await manager.createProcess({}, 80, 24, false);
            await setReparentConsoleWindow(false);
            await manager.relaunch({}, 80, 24, false);
            deepStrictEqual(
                terminalInstanceService.createdProcesses.map((p) => p.calls),
                [isWindows ? [sent(4), 'start'] : ['start'], ['start']]
            );
        });

        test('sets the parent window of a process relaunched after the setting is enabled', async () => {
            await setReparentConsoleWindow(false);
            await manager.setParentWindow(4);
            await manager.createProcess({}, 80, 24, false);
            await setReparentConsoleWindow(true);
            await manager.relaunch({}, 80, 24, false);
            deepStrictEqual(
                terminalInstanceService.createdProcesses.map((p) => p.calls),
                [['start'], isWindows ? [sent(4), 'start'] : ['start']]
            );
        });

        test('uses the window the terminal moved to while the setting was disabled', async () => {
            await manager.setParentWindow(4);
            await manager.createProcess({}, 80, 24, false);
            await setReparentConsoleWindow(false);
            await manager.setParentWindow(5);
            await setReparentConsoleWindow(true);
            await manager.relaunch({}, 80, 24, false);
            deepStrictEqual(
                terminalInstanceService.createdProcesses.map((p) => p.calls),
                isWindows
                    ? [
                          [sent(4), 'start'],
                          [sent(5), 'start']
                      ]
                    : [['start'], ['start']]
            );
        });

        test(`does not send the previous window's handle when the new window's handle is not found`, async () => {
            instantiationService.stub(IHostService, 'getNativeWindowHandle', (windowId: number) =>
                asPromise(() => (windowId === 5 ? undefined : windowHandle(windowId)))
            );
            await manager.setParentWindow(4);
            await manager.createProcess({}, 80, 24, false);
            await manager.setParentWindow(5);
            await manager.relaunch({}, 80, 24, false);
            deepStrictEqual(
                terminalInstanceService.createdProcesses.map((p) => p.calls),
                [isWindows ? [sent(4), 'start'] : ['start'], ['start']]
            );
        });
    });
});
