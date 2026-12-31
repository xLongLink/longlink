/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise, DeferredPromise, timeout } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { observableValue } from '@vswork/core/common/observable.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { runWithFakedTimers } from '@vswork/core/tests/common/timeTravelScheduler.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ExtensionLockQueue, IExtensionLockService } from '@vswork/platform/extensions/common/extensionLock.js';
import { ExtensionIdentifier } from '@vswork/platform/extensions/common/extensions.js';

import { MainThreadExtensionLocks } from '../../../../../src/vs/workbench/api/browser/mainThreadExtensionLocks.js';
import {
    ExtHostExtensionServiceShape,
    MainThreadExtensionServiceShape
} from '../../../../../src/vs/workbench/api/common/extHost.protocol.js';
import { ExtHostExtensionLocks } from '../../../../../src/vs/workbench/api/common/extHostExtensionLockService.js';
import { IHostUtils } from '../../../../../src/vs/workbench/api/common/extHostExtensionService.js';
import { SingleProxyRPCProtocol } from '../common/testRPCProtocol.js';

/**
 * Stands in for the state all windows share: the main process on desktop, Web Locks on the web.
 */
class TestExtensionLockService extends Disposable implements IExtensionLockService {
    declare readonly _serviceBrand: undefined;

    private readonly queue = this._register(new ExtensionLockQueue());

    acquire(requestId: string, extensionId: string): Promise<void> {
        return this.queue.acquire(requestId, extensionId);
    }

    release(requestId: string): Promise<void> {
        return asPromise(() => {
            this.queue.release(requestId);
        });
    }
}

suite('ExtensionLocks', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    const extensionId = new ExtensionIdentifier('publisher.extension');

    /**
     * An extension host and the main thread side of the window it belongs to.
     *
     * @param log Is told when the extension host is asked to drain its locks.
     * @param answersDrain Whether the extension host answers when it is asked to drain its locks.
     */
    function createExtensionHost(lockService: IExtensionLockService, log: string[] = [], answersDrain = true) {
        const isConnected = observableValue('isConnected', true);
        const mainThreadLocks = store.add(
            new MainThreadExtensionLocks(
                isConnected,
                new (class extends mock<ExtHostExtensionServiceShape>() {
                    override $drainExtensionLocks(): Promise<void> {
                        log.push('the extension host is asked to drain its locks');
                        return answersDrain ? extHostLocks.closeAll() : new Promise<void>(() => {});
                    }
                })(),
                lockService
            )
        );

        // What the extension host sends and what it is answered only travels while the connection
        // is up, and arrives in the order it was sent once the connection is back.
        let connectionRestored: DeferredPromise<void> | undefined;
        const travel = () => connectionRestored?.p;

        const onDidLoseConnection = store.add(new Emitter<void>());
        const extHostLocks = new ExtHostExtensionLocks(
            SingleProxyRPCProtocol(
                new (class extends mock<MainThreadExtensionServiceShape>() {
                    override async $acquireExtensionLock(callId: string, extensionId: string): Promise<void> {
                        await travel();
                        try {
                            await mainThreadLocks.acquire(callId, extensionId);
                        } finally {
                            await travel();
                        }
                    }
                    override async $releaseExtensionLock(callId: string): Promise<void> {
                        await travel();
                        mainThreadLocks.release(callId);
                    }
                })()
            ),
            new (class extends mock<IHostUtils>() {
                override readonly onDidLoseConnection = onDidLoseConnection.event;
            })()
        );

        return {
            isConnected,
            mainThreadLocks,
            extHostLocks,
            lock: extHostLocks.createLock(extensionId),
            /** The extension host notices that its connection is lost. */
            noticeConnectionLost(): void {
                onDidLoseConnection.fire();
            },
            /** The connection of a remote extension host breaks. Neither side has noticed yet. */
            interruptConnection(): void {
                connectionRestored = new DeferredPromise<void>();
            },
            /** The window reconnects, which is when the extension host learns about the loss at the latest. */
            restoreConnection(): void {
                onDidLoseConnection.fire();
                isConnected.set(true, undefined);
                void connectionRestored?.complete();
                connectionRestored = undefined;
            }
        };
    }

    /**
     * A task that logs what happens to it and runs until the test lets it finish.
     */
    function createTask(log: string[], name: string) {
        const result = new DeferredPromise<string>();
        return {
            finish: () => result.complete(name),
            run: async (token: CancellationToken) => {
                log.push(`${name} starts`);
                const listener = token.onCancellationRequested(() => log.push(`${name} is told to wrap up`));
                try {
                    return await result.p;
                } finally {
                    listener.dispose();
                    log.push(`${name} ends`);
                }
            }
        };
    }

    /**
     * Lets everything happen that can happen without the test doing something. All of it is
     * driven by promises, so it is done after one turn of the event loop.
     */
    const settle = () => timeout(0);

    /** Logs how a `withLock` call ends. */
    function logOutcome(log: string[], name: string, call: Promise<string>): void {
        call.then(
            (result) => log.push(`${name} call resolves with '${result}'`),
            (error) => log.push(`${name} call rejects: ${error instanceof Error ? error.message : String(error)}`)
        );
    }

    test('two extension hosts run their tasks one after the other, in the order they asked', async () => {
        const lockService = store.add(new TestExtensionLockService());
        const window1 = createExtensionHost(lockService);
        const window2 = createExtensionHost(lockService);
        const log: string[] = [];
        const task1 = createTask(log, 'window 1');
        const task2 = createTask(log, 'window 2');

        logOutcome(log, 'window 1', window1.lock.withLock(task1.run));
        logOutcome(log, 'window 2', window2.lock.withLock(task2.run));
        await settle();
        log.push('--- window 1 finishes');
        void task1.finish();
        await settle();
        log.push('--- window 2 finishes');
        void task2.finish();
        await settle();

        assert.deepStrictEqual(log, [
            'window 1 starts',
            '--- window 1 finishes',
            'window 1 ends',
            `window 1 call resolves with 'window 1'`,
            'window 2 starts',
            '--- window 2 finishes',
            'window 2 ends',
            `window 2 call resolves with 'window 2'`
        ]);
    });

    test('two calls in one extension host queue like calls in different windows', async () => {
        const { lock } = createExtensionHost(store.add(new TestExtensionLockService()));
        const log: string[] = [];
        const first = createTask(log, 'first');
        const second = createTask(log, 'second');

        logOutcome(log, 'first', lock.withLock(first.run));
        logOutcome(log, 'second', lock.withLock(second.run));
        await settle();
        log.push('--- first finishes');
        void first.finish();
        await settle();
        void second.finish();
        await settle();

        assert.deepStrictEqual(log, [
            'first starts',
            '--- first finishes',
            'first ends',
            `first call resolves with 'first'`,
            'second starts',
            'second ends',
            `second call resolves with 'second'`
        ]);
    });

    test('a task that fails passes its error on and releases the lock', async () => {
        const { lock } = createExtensionHost(store.add(new TestExtensionLockService()));
        const log: string[] = [];

        logOutcome(
            log,
            'rejecting',
            lock.withLock(() => {
                return Promise.reject(new Error('rejected'));
            })
        );
        logOutcome(
            log,
            'throwing',
            lock.withLock(() => {
                throw new Error('thrown');
            })
        );
        logOutcome(
            log,
            'succeeding',
            lock.withLock(() => Promise.resolve('done'))
        );
        await settle();

        assert.deepStrictEqual(log, [
            'rejecting call rejects: rejected',
            'throwing call rejects: thrown',
            `succeeding call resolves with 'done'`
        ]);
    });

    test('a call that the lock service fails passes the error on, and its request is given back', async () => {
        const log: string[] = [];
        const { lock } = createExtensionHost(
            new (class extends mock<IExtensionLockService>() {
                override acquire(): Promise<void> {
                    return Promise.reject(new Error('the lock service failed'));
                }
                override release(): Promise<void> {
                    return asPromise(() => {
                        log.push('the request is released');
                    });
                }
            })()
        );

        logOutcome(
            log,
            'failing',
            lock.withLock(() => Promise.resolve('done'))
        );
        await settle();

        assert.deepStrictEqual(log, ['the request is released', 'failing call rejects: the lock service failed']);
    });

    for (const [reason, goAway] of [
        ['exits', (host: ReturnType<typeof createExtensionHost>) => host.isConnected.set(false, undefined)],
        ['is disposed', (host: ReturnType<typeof createExtensionHost>) => host.mainThreadLocks.dispose()]
    ] as const) {
        test(`the lock is released when the extension host that holds it ${reason} while its task still runs`, async () => {
            const lockService = store.add(new TestExtensionLockService());
            const window1 = createExtensionHost(lockService);
            const window2 = createExtensionHost(lockService);
            const log: string[] = [];
            const task1 = createTask(log, 'window 1');
            const task2 = createTask(log, 'window 2');

            logOutcome(log, 'window 1', window1.lock.withLock(task1.run));
            logOutcome(log, 'window 2', window2.lock.withLock(task2.run));
            await settle();
            log.push(`--- the extension host of window 1 ${reason}`);
            goAway(window1);
            await settle();
            void task2.finish();
            await settle();
            log.push('--- the task of window 1 finishes after all');
            void task1.finish();
            await settle();

            assert.deepStrictEqual(log, [
                'window 1 starts',
                `--- the extension host of window 1 ${reason}`,
                'window 2 starts',
                'window 2 ends',
                `window 2 call resolves with 'window 2'`,
                '--- the task of window 1 finishes after all',
                'window 1 ends',
                `window 1 call resolves with 'window 1'`
            ]);
        });
    }

    test('a remote extension host that loses its connection loses its lock, and its waiting call queues again when it is back', async () => {
        const lockService = store.add(new TestExtensionLockService());
        const remote = createExtensionHost(lockService);
        const local = createExtensionHost(lockService);
        const log: string[] = [];
        const holding = createTask(log, 'remote holding');
        const waiting = createTask(log, 'remote waiting');
        const other = createTask(log, 'local');

        logOutcome(log, 'remote holding', remote.lock.withLock(holding.run));
        logOutcome(log, 'remote waiting', remote.lock.withLock(waiting.run));
        logOutcome(log, 'local', local.lock.withLock(other.run));
        await settle();
        log.push('--- connection lost');
        remote.interruptConnection();
        remote.isConnected.set(false, undefined);
        remote.noticeConnectionLost();
        await settle();
        log.push('--- connection back');
        remote.restoreConnection();
        await settle();
        void holding.finish();
        await settle();
        log.push('--- local finishes');
        void other.finish();
        await settle();
        void waiting.finish();
        await settle();

        assert.deepStrictEqual(log, [
            'remote holding starts',
            '--- connection lost',
            'remote holding is told to wrap up',
            'local starts',
            '--- connection back',
            'remote holding ends',
            `remote holding call resolves with 'remote holding'`,
            '--- local finishes',
            'local ends',
            `local call resolves with 'local'`,
            'remote waiting starts',
            'remote waiting ends',
            `remote waiting call resolves with 'remote waiting'`
        ]);
    });

    test('a grant that reaches a remote extension host only once it is reconnected does not start the task', async () => {
        const lockService = store.add(new TestExtensionLockService());
        const local = createExtensionHost(lockService);
        const remote = createExtensionHost(lockService);
        const log: string[] = [];
        const first = createTask(log, 'local 1');
        const second = createTask(log, 'local 2');
        const delayed = createTask(log, 'remote');

        logOutcome(log, 'local 1', local.lock.withLock(first.run));
        logOutcome(log, 'remote', remote.lock.withLock(delayed.run));
        await settle();
        log.push('--- the connection breaks, the lock is granted to the remote extension host');
        remote.interruptConnection();
        void first.finish();
        await settle();
        log.push('--- the window notices and takes the lock back');
        remote.isConnected.set(false, undefined);
        logOutcome(log, 'local 2', local.lock.withLock(second.run));
        await settle();
        log.push('--- connection back, the grant arrives');
        remote.restoreConnection();
        await settle();
        log.push('--- local 2 finishes');
        void second.finish();
        await settle();
        void delayed.finish();
        await settle();

        assert.deepStrictEqual(log, [
            'local 1 starts',
            '--- the connection breaks, the lock is granted to the remote extension host',
            'local 1 ends',
            `local 1 call resolves with 'local 1'`,
            '--- the window notices and takes the lock back',
            'local 2 starts',
            '--- connection back, the grant arrives',
            '--- local 2 finishes',
            'local 2 ends',
            `local 2 call resolves with 'local 2'`,
            'remote starts',
            'remote ends',
            `remote call resolves with 'remote'`
        ]);
    });

    test('draining twice does not wait twice for an extension host that does not answer', () =>
        runWithFakedTimers({}, async () => {
            const log: string[] = [];
            const { lock, mainThreadLocks } = createExtensionHost(
                store.add(new TestExtensionLockService()),
                log,
                false
            );
            const held = createTask(log, 'held');

            logOutcome(log, 'held', lock.withLock(held.run));
            await settle();
            const start = Date.now();
            await mainThreadLocks.drain();
            await mainThreadLocks.drain();
            log.push(`drained twice after ${Date.now() - start}ms`);
            void held.finish();
            await settle();

            assert.deepStrictEqual(log, [
                'held starts',
                'the extension host is asked to drain its locks',
                'drained twice after 5000ms',
                'held ends',
                `held call resolves with 'held'`
            ]);
        }));

    test('on shutdown the running task is told to wrap up and awaited, and all other calls are rejected', async () => {
        const { lock, extHostLocks } = createExtensionHost(store.add(new TestExtensionLockService()));
        const log: string[] = [];
        const running = createTask(log, 'running');
        const waiting = createTask(log, 'waiting');
        const late = createTask(log, 'late');

        logOutcome(log, 'running', lock.withLock(running.run));
        logOutcome(log, 'waiting', lock.withLock(waiting.run));
        await settle();
        log.push('--- shutdown starts');
        extHostLocks
            .closeAll()
            .then(() => log.push('locks are drained'))
            .catch(onUnexpectedError);
        logOutcome(log, 'late', lock.withLock(late.run));
        logOutcome(
            log,
            'activated late',
            extHostLocks.createLock(new ExtensionIdentifier('publisher.other')).withLock(late.run)
        );
        await settle();
        log.push('--- running finishes');
        void running.finish();
        await settle();

        const closed = (id: string) =>
            `The lock of extension '${id}' is no longer available because the extension is being deactivated.`;
        assert.deepStrictEqual(log, [
            'running starts',
            '--- shutdown starts',
            'running is told to wrap up',
            `late call rejects: ${closed('publisher.extension')}`,
            `activated late call rejects: ${closed('publisher.other')}`,
            `waiting call rejects: ${closed('publisher.extension')}`,
            '--- running finishes',
            'running ends',
            `running call resolves with 'running'`,
            'locks are drained'
        ]);
    });

    test('an extension host that is about to be stopped keeps its lock until its task has settled, but is granted nothing more', async () => {
        const lockService = store.add(new TestExtensionLockService());
        const log: string[] = [];
        const stopping = createExtensionHost(lockService, log);
        const other = createExtensionHost(lockService);
        const held = createTask(log, 'held');
        const waiting = createTask(log, 'waiting');
        const late = createTask(log, 'late');
        const otherWindow = createTask(log, 'other window');

        logOutcome(log, 'held', stopping.lock.withLock(held.run));
        logOutcome(log, 'waiting', stopping.lock.withLock(waiting.run));
        logOutcome(log, 'other window', other.lock.withLock(otherWindow.run));
        await settle();
        log.push('--- the extension host is about to be stopped');
        stopping.mainThreadLocks
            .drain()
            .then(() => log.push('the extension host is drained'))
            .catch(onUnexpectedError);
        logOutcome(log, 'late', stopping.lock.withLock(late.run));
        await settle();
        log.push('--- the task that holds the lock finishes');
        void held.finish();
        await settle();
        void otherWindow.finish();
        await settle();

        const closed = `The lock of extension 'publisher.extension' is no longer available because the extension is being deactivated.`;
        assert.deepStrictEqual(log, [
            'held starts',
            '--- the extension host is about to be stopped',
            'the extension host is asked to drain its locks',
            'held is told to wrap up',
            `late call rejects: ${closed}`,
            `waiting call rejects: ${closed}`,
            '--- the task that holds the lock finishes',
            'held ends',
            `held call resolves with 'held'`,
            'the extension host is drained',
            'other window starts',
            'other window ends',
            `other window call resolves with 'other window'`
        ]);
    });

    test('an extension host that holds no lock is not asked to drain when it is about to be stopped, and is granted nothing more', async () => {
        const lockService = store.add(new TestExtensionLockService());
        const log: string[] = [];
        const other = createExtensionHost(lockService);
        const stopping = createExtensionHost(lockService, log);
        const otherWindow = createTask(log, 'other window');
        const waiting = createTask(log, 'waiting');
        const late = createTask(log, 'late');

        logOutcome(log, 'other window', other.lock.withLock(otherWindow.run));
        logOutcome(log, 'waiting', stopping.lock.withLock(waiting.run));
        await settle();
        log.push('--- the extension host is about to be stopped');
        stopping.mainThreadLocks
            .drain()
            .then(() => log.push('the extension host is drained'))
            .catch(onUnexpectedError);
        logOutcome(log, 'late', stopping.lock.withLock(late.run));
        await settle();
        void otherWindow.finish();
        await settle();

        assert.deepStrictEqual(log, [
            'other window starts',
            '--- the extension host is about to be stopped',
            'the extension host is drained',
            'waiting call rejects: Canceled',
            'late call rejects: Canceled',
            'other window ends',
            `other window call resolves with 'other window'`
        ]);
    });

    test('closing the lock of one extension leaves the locks of other extensions alone', async () => {
        const { lock, extHostLocks } = createExtensionHost(store.add(new TestExtensionLockService()));
        const otherLock = extHostLocks.createLock(new ExtensionIdentifier('publisher.other'));
        const log: string[] = [];

        await extHostLocks.close(extensionId);
        logOutcome(
            log,
            'closed',
            lock.withLock(() => Promise.resolve('ran'))
        );
        logOutcome(
            log,
            'other',
            otherLock.withLock(() => Promise.resolve('ran'))
        );
        await settle();

        assert.deepStrictEqual(log, [
            `closed call rejects: The lock of extension 'publisher.extension' is no longer available because the extension is being deactivated.`,
            `other call resolves with 'ran'`
        ]);
    });
});
