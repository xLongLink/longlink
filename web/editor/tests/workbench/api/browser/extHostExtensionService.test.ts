/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise, DeferredPromise, timeout } from '@vswork/core/common/async.js';
import { errorHandler, onUnexpectedError, setUnexpectedErrorHandler } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { runWithFakedTimers } from '@vswork/core/tests/common/timeTravelScheduler.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ExtensionLockQueue } from '@vswork/platform/extensions/common/extensionLock.js';
import { ExtensionIdentifier, IExtensionDescription } from '@vswork/platform/extensions/common/extensions.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import type * as vscode from 'vscode';

import {
    MainThreadExtensionServiceShape,
    MainThreadSecretStateShape
} from '../../../../../src/vs/workbench/api/common/extHost.protocol.js';
import { IExtHostConfiguration } from '../../../../../src/vs/workbench/api/common/extHostConfiguration.js';
import { IExtensionModule } from '../../../../../src/vs/workbench/api/common/extHostExtensionActivator.js';
import { ExtHostExtensionLocks } from '../../../../../src/vs/workbench/api/common/extHostExtensionLockService.js';
import { AbstractExtHostExtensionService, IHostUtils } from '../../../../../src/vs/workbench/api/common/extHostExtensionService.js';
import { IExtHostInitDataService } from '../../../../../src/vs/workbench/api/common/extHostInitDataService.js';
import { IExtHostLocalizationService } from '../../../../../src/vs/workbench/api/common/extHostLocalizationService.js';
import { IExtHostManagedSockets } from '../../../../../src/vs/workbench/api/common/extHostManagedSockets.js';
import { IExtHostTerminalService } from '../../../../../src/vs/workbench/api/common/extHostTerminalService.js';
import { IExtHostTunnelService } from '../../../../../src/vs/workbench/api/common/extHostTunnelService.js';
import { ExtensionRuntime } from '../../../../../src/vs/workbench/api/common/extHostTypes.js';
import { IExtHostWorkspace } from '../../../../../src/vs/workbench/api/common/extHostWorkspace.js';
import { extensionHostTerminationBudgetMs } from '../../../../../src/vs/workbench/services/extensions/common/extensionHostProtocol.js';
import { nullExtensionDescription } from '../../../../../src/vs/workbench/services/extensions/common/extensions.js';
import { AnyCallRPCProtocol } from '../common/testRPCProtocol.js';

class TestExtHostExtensionService extends AbstractExtHostExtensionService {
    readonly extensionRuntime = ExtensionRuntime.Node;

    /** What the entry point of every extension resolves to. */
    extensionModule: IExtensionModule = {};

    protected async _beforeAlmostReadyToRunExtensions(): Promise<void> {}

    protected _getEntryPoint(): string {
        return 'main';
    }

    protected _loadCommonJSModule<T extends object | undefined>(): Promise<T> {
        return asPromise(() => {
            return this.extensionModule as T;
        });
    }

    protected _loadESMModule<T>(): Promise<T> {
        throw new Error('not supported');
    }

    async $setRemoteEnvironment(): Promise<void> {}

    override dispose(): void {
        super.dispose();
        // The extension host never disposes its registries, it exits instead
        this._myRegistry.dispose();
        this._globalRegistry.dispose();
    }
}

suite('ExtHostExtensionService - extension locks on termination', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    const unexpectedErrorHandler = errorHandler.getUnexpectedErrorHandler();
    teardown(() => setUnexpectedErrorHandler(unexpectedErrorHandler)); // `terminate` replaces it

    const extension: IExtensionDescription = {
        ...nullExtensionDescription,
        identifier: new ExtensionIdentifier('publisher.extension'),
        enabledApiProposals: ['extensionLock']
    };

    const closed = `The lock of extension 'publisher.extension' is no longer available because the extension is being deactivated.`;

    /**
     * Starts an extension host with one activated extension, and logs what the extension host
     * does to it and to the main thread.
     */
    async function startExtensionHost(deactivate: () => Promise<void> | void = () => {}) {
        const log: string[] = [];
        const start = Date.now();
        const exited = new DeferredPromise<void>();
        const deactivated = new DeferredPromise<void>();

        // The main thread: it owns the lock and stores secrets, for as long as the proxies work
        const lockQueue = store.add(new ExtensionLockQueue());
        let areProxiesValid = true;
        const rpcProtocol = {
            ...AnyCallRPCProtocol<
                Pick<MainThreadExtensionServiceShape, '$acquireExtensionLock' | '$releaseExtensionLock'> &
                    Pick<MainThreadSecretStateShape, '$setPassword'>
            >({
                $acquireExtensionLock: (callId, extensionId) => lockQueue.acquire(callId, extensionId),
                $releaseExtensionLock: (callId) => asPromise(() => lockQueue.release(callId)),
                $setPassword: (_extensionId, key) =>
                    asPromise(() => {
                        log.push(areProxiesValid ? `secret '${key}' is stored` : `secret '${key}' is lost`);
                    })
            }),
            dispose: () => {
                areProxiesValid = false;
                log.push('proxies are invalidated');
            }
        };

        const hostUtils: IHostUtils = {
            _serviceBrand: undefined,
            pid: undefined,
            exit: (code) => {
                log.push(`exit with code ${code} after ${Date.now() - start}ms`);
                void exited.complete();
            }
        };

        const service = store.add(
            new TestExtHostExtensionService(
                store.add(new TestInstantiationService()),
                hostUtils,
                rpcProtocol,
                new (class extends mock<IExtHostWorkspace>() {
                    override readonly onDidChangeWorkspace = Event.None;
                    override get workspace() {
                        return undefined;
                    }
                    override waitForInitializeCall() {
                        return Promise.resolve(true);
                    }
                })(),
                new (class extends mock<IExtHostConfiguration>() {
                    override getConfigProvider() {
                        return new Promise<never>(() => {});
                    }
                })(),
                new NullLogService(),
                new (class extends mock<IExtHostInitDataService>() {
                    override readonly extensions = {
                        versionId: 1,
                        allExtensions: [extension],
                        myExtensions: [extension.identifier],
                        activationEvents: { [extension.identifier.value]: ['*'] }
                    };
                    override readonly remote = { isRemote: false, authority: undefined, connectionData: null };
                    override readonly autoStart = true;
                })(),
                {
                    _serviceBrand: undefined,
                    whenReady: Promise.resolve(),
                    workspaceValue: () => undefined,
                    globalValue: () => URI.file('/globalStorage'),
                    onWillDeactivateAll: () => {}
                },
                new (class extends mock<IExtHostTunnelService>() {})(),
                new (class extends mock<IExtHostTerminalService>() {
                    override dispose() {}
                })(),
                new (class extends mock<IExtHostLocalizationService>() {})(),
                new (class extends mock<IExtHostManagedSockets>() {})(),
                new ExtHostExtensionLocks(rpcProtocol, hostUtils)
            )
        );

        const activated = new DeferredPromise<vscode.ExtensionContext>();
        service.extensionModule = {
            activate: (context) =>
                asPromise(() => {
                    void activated.complete(context);
                    return {};
                }),
            deactivate: () => {
                log.push('deactivate is called');
                void deactivated.complete();
                return deactivate();
            }
        };
        await service.initialize();

        return { service, log, start, exited, deactivated, context: await activated.p };
    }

    /**
     * A task that stores a secret as its last step, once the test lets it.
     */
    function createTask(log: string[], context: vscode.ExtensionContext) {
        const started = new DeferredPromise<void>();
        const proceed = new DeferredPromise<void>();
        return {
            started: started.p,
            proceed: () => proceed.complete(),
            run: async (token: vscode.CancellationToken) => {
                log.push('task starts');
                void started.complete();
                const listener = token.onCancellationRequested(() => log.push('task is told to wrap up'));
                try {
                    await proceed.p;
                    await context.secrets.store('token', 'refreshed');
                } finally {
                    listener.dispose();
                    log.push('task ends');
                }
            }
        };
    }

    test('the task that holds the lock finishes before the proxies are invalidated and before deactivate is called', () =>
        runWithFakedTimers({}, async () => {
            const { service, log, exited, context } = await startExtensionHost();
            const task = createTask(log, context);

            const held = context.withLock(task.run);
            await task.started;
            log.push('--- terminate');
            service.terminate('test');
            await context
                .withLock(() => asPromise(() => log.push('late task starts')))
                .then(undefined, (error) =>
                    log.push(`late call rejects: ${error instanceof Error ? error.message : String(error)}`)
                );
            log.push('--- the task proceeds');
            Promise.resolve(task.proceed()).catch(onUnexpectedError);
            await held;
            await exited.p;

            assert.deepStrictEqual(log, [
                'task starts',
                '--- terminate',
                'task is told to wrap up',
                `late call rejects: ${closed}`,
                '--- the task proceeds',
                `secret 'token' is stored`,
                'task ends',
                'proxies are invalidated',
                'deactivate is called',
                'exit with code 0 after 0ms'
            ]);
        }));

    test('a task that does not finish in time is not waited for any longer, and deactivate is not called while it runs', () =>
        runWithFakedTimers({}, async () => {
            const { service, log, exited, deactivated, context } = await startExtensionHost();
            const task = createTask(log, context);

            const held = context.withLock(task.run);
            await task.started;
            log.push('--- terminate');
            service.terminate('test');
            await exited.p;
            Promise.resolve(task.proceed()).catch(onUnexpectedError);
            await held;
            await deactivated.p;

            assert.deepStrictEqual(log, [
                'task starts',
                '--- terminate',
                'task is told to wrap up',
                'proxies are invalidated',
                `exit with code 0 after ${extensionHostTerminationBudgetMs}ms`,
                `secret 'token' is lost`,
                'task ends',
                'deactivate is called'
            ]);
        }));

    test('draining the locks ahead of the termination does not extend the time extensions get', () =>
        runWithFakedTimers({}, async () => {
            const { service, log, start, exited, context } = await startExtensionHost(
                () => new Promise<void>(() => {})
            );
            const task = createTask(log, context);

            const held = context.withLock(task.run);
            await task.started;
            log.push('--- the main thread asks to drain the locks');
            const drained = service
                .$drainExtensionLocks()
                .then(() => log.push(`locks are drained after ${Date.now() - start}ms`));
            await timeout(3000);
            Promise.resolve(task.proceed()).catch(onUnexpectedError);
            await held;
            await drained;
            log.push('--- terminate');
            service.terminate('test');
            await exited.p;

            assert.deepStrictEqual(log, [
                'task starts',
                '--- the main thread asks to drain the locks',
                'task is told to wrap up',
                `secret 'token' is stored`,
                'task ends',
                'locks are drained after 3000ms',
                '--- terminate',
                'proxies are invalidated',
                'deactivate is called',
                `exit with code 0 after ${extensionHostTerminationBudgetMs}ms`
            ]);
        }));
});
