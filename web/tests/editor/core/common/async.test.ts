/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import * as async from '@/base/common/async.js';
import { CancellationTokenSource } from '@/base/common/cancellation.js';
import { isCancellationError, onUnexpectedError } from '@/base/common/errors.js';
import { Event } from '@/base/common/event.js';
import { DisposableStore } from '@/base/common/lifecycle.js';
import { isWeb } from '@/base/common/platform.js';
import * as MicrotaskDelay from '@/base/common/symbols.js';
import { URI } from '@/base/common/uri.js';
import { runWithFakedTimers } from '@web/tests/editor/core/common/timeTravelScheduler.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/tests/editor/core/common/utils.js';

suite('Async', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    suite('TaskQueue', () => {
        test('clearing skips pending work without interrupting the active task', async () => {
            const queue = new async.TaskQueue();
            const gate = new async.DeferredPromise<number>();
            const active = queue.schedule(() => gate.p);
            const cancelled = queue.schedule(() => assert.fail('cancelled task ran'));
            const skipped = queue.scheduleSkipIfCleared(() => assert.fail('skipped task ran'));
            queue.clearPending();
            await assert.rejects(cancelled, isCancellationError);
            assert.strictEqual(await skipped, undefined);
            await gate.complete(7);
            assert.strictEqual(await active, 7);
        });

        test('starts the next task before the previous rejection is observed', async () => {
            const queue = new async.TaskQueue();
            const gate = new async.DeferredPromise<void>();
            const first = queue.schedule(() => gate.p);
            let started = false;
            const second = queue.schedule(() => {
                started = true;
                return 'done';
            });
            assert.strictEqual(started, false);
            void gate.error(new Error('failed'));
            await first.then(
                () => assert.fail('expected rejection'),
                (error: unknown) => {
                    assert.ok(error instanceof Error);
                    assert.strictEqual(error.message, 'failed');
                    assert.strictEqual(started, true);
                }
            );
            assert.strictEqual(await second, 'done');
        });
    });

    suite('cancelablePromise', function () {
        test(`set token, don't wait for inner promise`, function () {
            let canceled = 0;
            const promise = async.createCancelablePromise((token) => {
                store.add(
                    token.onCancellationRequested((_) => {
                        canceled += 1;
                    })
                );
                return new Promise((_resolve) => {
                    /*never*/
                });
            });
            const result = promise.then(
                (_) => assert.ok(false),
                (err) => {
                    assert.strictEqual(canceled, 1);
                    assert.ok(isCancellationError(err));
                }
            );
            promise.cancel();
            promise.cancel(); // cancel only once
            return result;
        });

        test('cancel despite inner promise being resolved', function () {
            let canceled = 0;
            const promise = async.createCancelablePromise((token) => {
                store.add(
                    token.onCancellationRequested((_) => {
                        canceled += 1;
                    })
                );
                return Promise.resolve(1234);
            });
            const result = promise.then(
                (_) => assert.ok(false),
                (err) => {
                    assert.strictEqual(canceled, 1);
                    assert.ok(isCancellationError(err));
                }
            );
            promise.cancel();
            return result;
        });

        test('cancel disposes result', function () {
            const store = new DisposableStore();

            const promise = async.createCancelablePromise((_token) => {
                return Promise.resolve(store);
            });
            promise.then(
                (_) => assert.ok(false),
                (err) => {
                    assert.ok(isCancellationError(err));
                    assert.ok(store.isDisposed);
                }
            );

            promise.cancel();
        });

        // Cancelling a sync cancelable promise will fire the cancelled token.
        // Also, every `then` callback runs in another execution frame.
        test('execution order (sync)', function () {
            const order: string[] = [];

            const cancellablePromise = async.createCancelablePromise((token) => {
                order.push('in callback');
                store.add(token.onCancellationRequested((_) => order.push('cancelled')));
                return Promise.resolve(1234);
            });

            order.push('afterCreate');

            const promise = cancellablePromise.then(undefined, (_err) => null).then(() => order.push('finally'));

            cancellablePromise.cancel();
            order.push('afterCancel');

            return promise.then(() =>
                assert.deepStrictEqual(order, ['in callback', 'afterCreate', 'cancelled', 'afterCancel', 'finally'])
            );
        });

        // Cancelling an async cancelable promise is just the same as a sync cancellable promise.
        test('execution order (async)', function () {
            const order: string[] = [];

            const cancellablePromise = async.createCancelablePromise((token) => {
                order.push('in callback');
                store.add(token.onCancellationRequested((_) => order.push('cancelled')));
                return new Promise((c) => {
                    setTimeout(c.bind(1234), 0);
                });
            });

            order.push('afterCreate');

            const promise = cancellablePromise.then(undefined, (_err) => null).then(() => order.push('finally'));

            cancellablePromise.cancel();
            order.push('afterCancel');

            return promise.then(() =>
                assert.deepStrictEqual(order, ['in callback', 'afterCreate', 'cancelled', 'afterCancel', 'finally'])
            );
        });

        test('execution order (async with late listener)', async function () {
            const order: string[] = [];

            const cancellablePromise = async.createCancelablePromise(async (token) => {
                order.push('in callback');

                await async.timeout(0);
                store.add(token.onCancellationRequested((_) => order.push('cancelled')));
                cancellablePromise.cancel();
                order.push('afterCancel');
            });

            order.push('afterCreate');

            const promise = cancellablePromise.then(undefined, (_err) => null).then(() => order.push('finally'));

            return promise.then(() =>
                assert.deepStrictEqual(order, ['in callback', 'afterCreate', 'cancelled', 'afterCancel', 'finally'])
            );
        });

        test('get inner result', async function () {
            const promise = async.createCancelablePromise((_token) => {
                return async.timeout(12).then((_) => 1234);
            });

            const result = await promise;
            assert.strictEqual(result, 1234);
        });
    });

    suite('raceCancellablePromises', function () {
        test('preserves the result and cancels only the losing promises', async function () {
            let resolveWinner!: (value: number) => void;
            let winnerCancellations = 0;
            let loserCancellations = 0;
            const winner = Object.assign(
                new Promise<number>((resolve) => {
                    resolveWinner = resolve;
                }),
                { cancel: () => winnerCancellations++ }
            );
            const loser = Object.assign(new Promise<number>(() => {}), { cancel: () => loserCancellations++ });
            const race = async.raceCancellablePromises([winner, loser]);

            resolveWinner(42);

            assert.deepStrictEqual(
                { result: await race, winnerCancellations, loserCancellations },
                { result: 42, winnerCancellations: 0, loserCancellations: 1 }
            );
        });

        test('preserves the error, cancels all promises, and handles cleanup rejection', async function () {
            const expectedError = new Error('expected');
            let rejectingPromiseCancellations = 0;
            let pendingPromiseCancellations = 0;
            const unhandledRejections: unknown[] = [];
            const onUnhandledRejection = (reason: unknown) => unhandledRejections.push(reason);
            const onBrowserUnhandledRejection = (event: PromiseRejectionEvent) => onUnhandledRejection(event.reason);
            if (isWeb) {
                globalThis.addEventListener('unhandledrejection', onBrowserUnhandledRejection);
            } else {
                process.on('unhandledRejection', onUnhandledRejection);
            }
            const rejectingPromise = Object.assign(Promise.reject(expectedError), {
                cancel: () => rejectingPromiseCancellations++
            });
            const pendingPromise = Object.assign(new Promise<void>(() => {}), {
                cancel: () => pendingPromiseCancellations++
            });

            try {
                let actualError: unknown;
                try {
                    await async.raceCancellablePromises([rejectingPromise, pendingPromise]);
                } catch (error) {
                    actualError = error;
                }
                await async.timeout(0);
                assert.deepStrictEqual(
                    {
                        preservesError: actualError === expectedError,
                        rejectingPromiseCancellations,
                        pendingPromiseCancellations,
                        unhandledRejections
                    },
                    {
                        preservesError: true,
                        rejectingPromiseCancellations: 1,
                        pendingPromiseCancellations: 1,
                        unhandledRejections: []
                    }
                );
            } finally {
                if (isWeb) {
                    globalThis.removeEventListener('unhandledrejection', onBrowserUnhandledRejection);
                } else {
                    process.off('unhandledRejection', onUnhandledRejection);
                }
            }
        });

        test('explicit cancellation cancels all pending promises', async function () {
            const cancellationCounts = [0, 0];
            const promises = cancellationCounts.map((_, index) =>
                async.createCancelablePromise((token) => {
                    store.add(token.onCancellationRequested(() => cancellationCounts[index]++));
                    return new Promise<void>(() => {});
                })
            );
            const race = async.raceCancellablePromises(promises);

            race.cancel();
            let cancellationError: unknown;
            try {
                await race;
            } catch (error) {
                cancellationError = error;
            }

            assert.deepStrictEqual(
                { isCancellationError: isCancellationError(cancellationError), cancellationCounts },
                { isCancellationError: true, cancellationCounts: [1, 1] }
            );
        });
    });

    suite('Throttler', function () {
        test('non async', function () {
            let count = 0;
            const factory = () => {
                return Promise.resolve(++count);
            };

            const throttler = new async.Throttler();

            return Promise.all([
                throttler.queue(factory).then((result) => {
                    assert.strictEqual(result, 1);
                }),
                throttler.queue(factory).then((result) => {
                    assert.strictEqual(result, 2);
                }),
                throttler.queue(factory).then((result) => {
                    assert.strictEqual(result, 2);
                }),
                throttler.queue(factory).then((result) => {
                    assert.strictEqual(result, 2);
                }),
                throttler.queue(factory).then((result) => {
                    assert.strictEqual(result, 2);
                })
            ]).then(() => assert.strictEqual(count, 2));
        });

        test('async', () => {
            let count = 0;
            const factory = () => async.timeout(0).then(() => ++count);

            const throttler = new async.Throttler();

            return Promise.all([
                throttler.queue(factory).then((result) => {
                    assert.strictEqual(result, 1);
                }),
                throttler.queue(factory).then((result) => {
                    assert.strictEqual(result, 2);
                }),
                throttler.queue(factory).then((result) => {
                    assert.strictEqual(result, 2);
                }),
                throttler.queue(factory).then((result) => {
                    assert.strictEqual(result, 2);
                }),
                throttler.queue(factory).then((result) => {
                    assert.strictEqual(result, 2);
                })
            ]).then(() => {
                return Promise.all([
                    throttler.queue(factory).then((result) => {
                        assert.strictEqual(result, 3);
                    }),
                    throttler.queue(factory).then((result) => {
                        assert.strictEqual(result, 4);
                    }),
                    throttler.queue(factory).then((result) => {
                        assert.strictEqual(result, 4);
                    }),
                    throttler.queue(factory).then((result) => {
                        assert.strictEqual(result, 4);
                    }),
                    throttler.queue(factory).then((result) => {
                        assert.strictEqual(result, 4);
                    })
                ]);
            });
        });

        test('last factory should be the one getting called', function () {
            const factoryFactory = (n: number) => () => {
                return async.timeout(0).then(() => n);
            };

            const throttler = new async.Throttler();

            const promises: Promise<unknown>[] = [];

            promises.push(
                throttler.queue(factoryFactory(1)).then((n) => {
                    assert.strictEqual(n, 1);
                })
            );
            promises.push(
                throttler.queue(factoryFactory(2)).then((n) => {
                    assert.strictEqual(n, 3);
                })
            );
            promises.push(
                throttler.queue(factoryFactory(3)).then((n) => {
                    assert.strictEqual(n, 3);
                })
            );

            return Promise.all(promises);
        });

        for (const activeRejects of [false, true]) {
            test(`propagates queued errors after the active task ${activeRejects ? 'fails' : 'succeeds'}`, async () => {
                const throttler = store.add(new async.Throttler());
                const activeTask = new async.DeferredPromise<number>();
                const activeError = new Error('Active task failed');
                const queuedError = new Error('Queued task failed');
                let queuedCalls = 0;
                const factory = () =>
                    async.asPromise(() => {
                        queuedCalls++;
                        throw queuedError;
                    });
                const results = Promise.allSettled([
                    throttler.queue(() => activeTask.p),
                    throttler.queue(factory),
                    throttler.queue(factory)
                ]);

                if (activeRejects) {
                    void activeTask.error(activeError);
                } else {
                    void activeTask.complete(1);
                }

                const settled = await results;
                const recovered = await throttler.queue(() => Promise.resolve(2));
                assert.deepStrictEqual(
                    { settled, queuedCalls, recovered },
                    {
                        settled: [
                            activeRejects
                                ? { status: 'rejected', reason: activeError }
                                : { status: 'fulfilled', value: 1 },
                            { status: 'rejected', reason: queuedError },
                            { status: 'rejected', reason: queuedError }
                        ],
                        queuedCalls: 1,
                        recovered: 2
                    }
                );
            });
        }

        test('disposal after queueing', async () => {
            let factoryCalls = 0;
            const factory = async () => {
                factoryCalls++;
                return async.timeout(0);
            };

            const throttler = new async.Throttler();
            const promises: Promise<unknown>[] = [];

            promises.push(throttler.queue(factory));
            promises.push(throttler.queue(factory));
            throttler.dispose();

            await Promise.all(promises);
            assert.strictEqual(factoryCalls, 1);
        });

        test('disposal before queueing', async () => {
            let factoryCalls = 0;
            const factory = async () => {
                factoryCalls++;
                return async.timeout(0);
            };

            const throttler = new async.Throttler();
            const promises: Promise<unknown>[] = [];

            throttler.dispose();
            promises.push(throttler.queue(factory));

            try {
                await Promise.all(promises);
                assert.fail('should fail');
            } catch {
                assert.strictEqual(factoryCalls, 0);
            }
        });

        test('disposal releases the queued factory', async () => {
            const throttler = new async.Throttler();
            const activeTask = new async.DeferredPromise<void>();
            let queuedCalls = 0;

            const active = throttler.queue(() => activeTask.p);
            const queued = throttler.queue(() =>
                async.asPromise(() => {
                    queuedCalls++;
                })
            );
            throttler.dispose();
            const retainedAfterDispose = (throttler as unknown as { queuedPromiseFactory: unknown })
                .queuedPromiseFactory;

            void activeTask.complete();
            await Promise.all([active, queued]);
            assert.deepStrictEqual(
                { retainedAfterDispose, queuedCalls },
                { retainedAfterDispose: null, queuedCalls: 0 }
            );
        });
    });

    suite('Delayer', function () {
        function getDelayerTask(delayer: async.Delayer<unknown>): unknown {
            return (delayer as unknown as { task: unknown }).task;
        }

        test('simple', () => {
            let count = 0;
            const factory = () => {
                return Promise.resolve(++count);
            };

            const delayer = new async.Delayer(0);
            const promises: Promise<unknown>[] = [];

            assert(!delayer.isTriggered());

            promises.push(
                delayer.trigger(factory).then((result) => {
                    assert.strictEqual(result, 1);
                    assert(!delayer.isTriggered());
                })
            );
            assert(delayer.isTriggered());

            promises.push(
                delayer.trigger(factory).then((result) => {
                    assert.strictEqual(result, 1);
                    assert(!delayer.isTriggered());
                })
            );
            assert(delayer.isTriggered());

            promises.push(
                delayer.trigger(factory).then((result) => {
                    assert.strictEqual(result, 1);
                    assert(!delayer.isTriggered());
                })
            );
            assert(delayer.isTriggered());

            return Promise.all(promises).then(() => {
                assert(!delayer.isTriggered());
            });
        });

        test('microtask delay simple', () => {
            let count = 0;
            const factory = () => {
                return Promise.resolve(++count);
            };

            const delayer = new async.Delayer(MicrotaskDelay.MicrotaskDelay);
            const promises: Promise<unknown>[] = [];

            assert(!delayer.isTriggered());

            promises.push(
                delayer.trigger(factory).then((result) => {
                    assert.strictEqual(result, 1);
                    assert(!delayer.isTriggered());
                })
            );
            assert(delayer.isTriggered());

            promises.push(
                delayer.trigger(factory).then((result) => {
                    assert.strictEqual(result, 1);
                    assert(!delayer.isTriggered());
                })
            );
            assert(delayer.isTriggered());

            promises.push(
                delayer.trigger(factory).then((result) => {
                    assert.strictEqual(result, 1);
                    assert(!delayer.isTriggered());
                })
            );
            assert(delayer.isTriggered());

            return Promise.all(promises).then(() => {
                assert(!delayer.isTriggered());
            });
        });

        suite('ThrottledDelayer', () => {
            test('promise should resolve if disposed', async () => {
                const throttledDelayer = new async.ThrottledDelayer<void>(100);
                const promise = throttledDelayer.trigger(async () => {}, 0);
                throttledDelayer.dispose();

                try {
                    await promise;
                    assert.fail('SHOULD NOT BE HERE');
                } catch {
                    // OK
                }
            });

            test('trigger after dispose throws', async () => {
                const throttledDelayer = new async.ThrottledDelayer<void>(100);
                throttledDelayer.dispose();
                await assert.rejects(() => throttledDelayer.trigger(async () => {}, 0));
            });

            test('cancel releases the pending task', async () => {
                const throttledDelayer = store.add(new async.ThrottledDelayer<number>(0));
                let taskCalls = 0;

                const canceled = throttledDelayer.trigger(() => async.asPromise(() => ++taskCalls));
                throttledDelayer.cancel();
                const retainedAfterCancel = getDelayerTask(
                    (throttledDelayer as unknown as { delayer: async.Delayer<unknown> }).delayer
                );

                const canceledWithCancellationError = await canceled.then(() => false, isCancellationError);
                const result = await throttledDelayer.trigger(() => Promise.resolve(42));
                assert.deepStrictEqual(
                    { retainedAfterCancel, canceledWithCancellationError, taskCalls, result },
                    { retainedAfterCancel: null, canceledWithCancellationError: true, taskCalls: 0, result: 42 }
                );
            });
        });

        test('simple cancel', function () {
            let count = 0;
            const factory = () => {
                return Promise.resolve(++count);
            };

            const delayer = new async.Delayer(0);

            assert(!delayer.isTriggered());

            const p = delayer.trigger(factory).then(
                () => {
                    assert(false);
                },
                () => {
                    assert(true, 'yes, it was cancelled');
                }
            );

            assert(delayer.isTriggered());
            delayer.cancel();
            assert(!delayer.isTriggered());

            return p;
        });

        test('simple cancel microtask', function () {
            let count = 0;
            const factory = () => {
                return Promise.resolve(++count);
            };

            const delayer = new async.Delayer(MicrotaskDelay.MicrotaskDelay);

            assert(!delayer.isTriggered());

            const p = delayer.trigger(factory).then(
                () => {
                    assert(false);
                },
                () => {
                    assert(true, 'yes, it was cancelled');
                }
            );

            assert(delayer.isTriggered());
            delayer.cancel();
            assert(!delayer.isTriggered());

            return p;
        });

        test('cancel should cancel all calls to trigger', function () {
            let count = 0;
            const factory = () => {
                return Promise.resolve(++count);
            };

            const delayer = new async.Delayer(0);
            const promises: Promise<unknown>[] = [];

            assert(!delayer.isTriggered());

            promises.push(
                delayer.trigger(factory).then(undefined, () => {
                    assert(true, 'yes, it was cancelled');
                })
            );
            assert(delayer.isTriggered());

            promises.push(
                delayer.trigger(factory).then(undefined, () => {
                    assert(true, 'yes, it was cancelled');
                })
            );
            assert(delayer.isTriggered());

            promises.push(
                delayer.trigger(factory).then(undefined, () => {
                    assert(true, 'yes, it was cancelled');
                })
            );
            assert(delayer.isTriggered());

            delayer.cancel();

            return Promise.all(promises).then(() => {
                assert(!delayer.isTriggered());
            });
        });

        test('trigger, cancel, then trigger again', function () {
            let count = 0;
            const factory = () => {
                return Promise.resolve(++count);
            };

            const delayer = new async.Delayer(0);
            let promises: Promise<unknown>[] = [];

            assert(!delayer.isTriggered());

            const p = delayer.trigger(factory).then((result) => {
                assert.strictEqual(result, 1);
                assert(!delayer.isTriggered());

                promises.push(
                    delayer.trigger(factory).then(undefined, () => {
                        assert(true, 'yes, it was cancelled');
                    })
                );
                assert(delayer.isTriggered());

                promises.push(
                    delayer.trigger(factory).then(undefined, () => {
                        assert(true, 'yes, it was cancelled');
                    })
                );
                assert(delayer.isTriggered());

                delayer.cancel();

                const p = Promise.all(promises).then(() => {
                    promises = [];

                    assert(!delayer.isTriggered());

                    promises.push(
                        delayer.trigger(factory).then(() => {
                            assert.strictEqual(result, 1);
                            assert(!delayer.isTriggered());
                        })
                    );
                    assert(delayer.isTriggered());

                    promises.push(
                        delayer.trigger(factory).then(() => {
                            assert.strictEqual(result, 1);
                            assert(!delayer.isTriggered());
                        })
                    );
                    assert(delayer.isTriggered());

                    const p = Promise.all(promises).then(() => {
                        assert(!delayer.isTriggered());
                    });

                    assert(delayer.isTriggered());

                    return p;
                });

                return p;
            });

            assert(delayer.isTriggered());

            return p;
        });

        test('last task should be the one getting called', function () {
            const factoryFactory = (n: number) => () => {
                return Promise.resolve(n);
            };

            const delayer = new async.Delayer(0);
            const promises: Promise<unknown>[] = [];

            assert(!delayer.isTriggered());

            promises.push(
                delayer.trigger(factoryFactory(1)).then((n) => {
                    assert.strictEqual(n, 3);
                })
            );
            promises.push(
                delayer.trigger(factoryFactory(2)).then((n) => {
                    assert.strictEqual(n, 3);
                })
            );
            promises.push(
                delayer.trigger(factoryFactory(3)).then((n) => {
                    assert.strictEqual(n, 3);
                })
            );

            const p = Promise.all(promises).then(() => {
                assert(!delayer.isTriggered());
            });

            assert(delayer.isTriggered());

            return p;
        });

        for (const release of ['cancel', 'dispose'] as const) {
            test(`${release} releases the pending task`, async () => {
                const delayer = store.add(new async.Delayer<number>(0));
                let taskCalls = 0;

                const canceled = delayer.trigger(() => ++taskCalls);
                delayer[release]();
                const retainedAfterRelease = getDelayerTask(delayer);

                const canceledWithCancellationError = await canceled.then(() => false, isCancellationError);
                const result = await delayer.trigger(() => 42);
                assert.deepStrictEqual(
                    { retainedAfterRelease, canceledWithCancellationError, taskCalls, result },
                    { retainedAfterRelease: null, canceledWithCancellationError: true, taskCalls: 0, result: 42 }
                );
            });
        }

        test('cancel after the delay elapsed does not run the task', async () => {
            const delayer = store.add(new async.Delayer<number>(MicrotaskDelay.MicrotaskDelay));
            let taskCalls = 0;

            const canceled = delayer.trigger(() => ++taskCalls);
            // runs after the delay elapsed but before the task is invoked
            queueMicrotask(() => delayer.cancel());

            const canceledWithCancellationError = await canceled.then(() => false, isCancellationError);
            assert.deepStrictEqual(
                { canceledWithCancellationError, taskCalls },
                { canceledWithCancellationError: true, taskCalls: 0 }
            );
        });

        test('cancel and trigger after the delay elapsed settles both triggers', async () => {
            const delayer = store.add(new async.Delayer<number>(MicrotaskDelay.MicrotaskDelay));
            const calls: string[] = [];

            const canceled = delayer.trigger(() => {
                calls.push('canceled');
                return 1;
            });
            let retriggered!: Promise<number | string>;
            // runs after the delay elapsed but before the canceled task is invoked
            queueMicrotask(() => {
                delayer.cancel();
                retriggered = delayer.trigger(() => {
                    calls.push('retriggered');
                    return 2;
                });
            });

            const canceledResult = await canceled.then(
                (value) => value,
                (error: unknown) => (isCancellationError(error) ? 'canceled' : error)
            );
            const stillPending = async.timeout(10);
            const retriggeredResult = await Promise.race([retriggered, stillPending.then(() => 'pending')]);
            stillPending.cancel();
            assert.deepStrictEqual(
                { canceledResult, retriggeredResult, calls },
                { canceledResult: 'canceled', retriggeredResult: 2, calls: ['retriggered'] }
            );
        });
    });

    suite('sequence', () => {
        test('defers factories, skips missing values and stops at the first failure', async () => {
            const calls: number[] = [];
            const values = async.sequence<number | null>([
                async () => {
                    calls.push(1);
                    return null;
                },
                async () => 0
            ]);

            assert.deepStrictEqual(calls, []);
            assert.deepStrictEqual(await values, [0]);

            await assert.rejects(async.sequence([
                async () => { throw new Error('failed'); },
                async () => calls.push(2)
            ]), /failed/);
            assert.deepStrictEqual(calls, [1]);
        });

        test('simple', () => {
            const factoryFactory = (n: number) => () => {
                return Promise.resolve(n);
            };

            return async
                .sequence([
                    factoryFactory(1),
                    factoryFactory(2),
                    factoryFactory(3),
                    factoryFactory(4),
                    factoryFactory(5)
                ])
                .then((result) => {
                    assert.strictEqual(5, result.length);
                    assert.strictEqual(1, result[0]);
                    assert.strictEqual(2, result[1]);
                    assert.strictEqual(3, result[2]);
                    assert.strictEqual(4, result[3]);
                    assert.strictEqual(5, result[4]);
                });
        });
    });

    suite('Limiter', () => {
        test('releases a slot after a queued factory throws synchronously', async () => {
            const limiter = new async.Limiter<number>(1);
            const gate = new async.DeferredPromise<number>();
            const first = limiter.queue(() => gate.p);
            const failed = limiter.queue(() => {
                throw new Error('failed to start');
            });
            const last = limiter.queue(async () => 3);

            await gate.complete(1);

            await assert.rejects(failed, /failed to start/);
            assert.deepStrictEqual(await Promise.all([first, last]), [1, 3]);
            await limiter.whenIdle();
            assert.strictEqual(limiter.size, 0);
            limiter.dispose();
        });

        test('assert degree of paralellism', function () {
            let activePromises = 0;
            const factoryFactory = (n: number) => () => {
                activePromises++;
                assert(activePromises < 6);
                return async.timeout(0).then(() => {
                    activePromises--;
                    return n;
                });
            };

            const limiter = new async.Limiter(5);

            const promises: Promise<unknown>[] = [];
            [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].forEach((n) => promises.push(limiter.queue(factoryFactory(n))));

            return Promise.all(promises).then((res) => {
                assert.strictEqual(10, res.length);
                assert.deepStrictEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], res);
            });
        });
    });

    suite('Queue', () => {
        test('simple', function () {
            const queue = new async.Queue();

            let syncPromise = false;
            const f1 = () => Promise.resolve(true).then(() => (syncPromise = true));

            let asyncPromise = false;
            const f2 = () => async.timeout(10).then(() => (asyncPromise = true));

            assert.strictEqual(queue.size, 0);

            Promise.resolve(queue.queue(f1)).catch(onUnexpectedError);
            assert.strictEqual(queue.size, 1);

            const p = queue.queue(f2);
            assert.strictEqual(queue.size, 2);
            return p.then(() => {
                assert.strictEqual(queue.size, 0);
                assert.ok(syncPromise);
                assert.ok(asyncPromise);
            });
        });

        test('stop processing on dispose', async function () {
            const queue = new async.Queue();

            let workCounter = 0;
            const task = async () => {
                await async.timeout(0);
                workCounter++;
                queue.dispose(); // DISPOSE HERE
            };

            const p1 = queue.queue(task);
            Promise.resolve(queue.queue(task)).catch(onUnexpectedError);
            Promise.resolve(queue.queue(task)).catch(onUnexpectedError);
            assert.strictEqual(queue.size, 3);

            await p1;

            assert.strictEqual(workCounter, 1);
        });

        test('stop on clear', async function () {
            const queue = new async.Queue();

            let workCounter = 0;
            const task = async () => {
                await async.timeout(0);
                workCounter++;
                queue.clear(); // CLEAR HERE
                assert.strictEqual(queue.size, 1); // THIS task is still running
            };

            const p1 = queue.queue(task);
            Promise.resolve(queue.queue(task)).catch(onUnexpectedError);
            Promise.resolve(queue.queue(task)).catch(onUnexpectedError);
            assert.strictEqual(queue.size, 3);

            await p1;
            assert.strictEqual(workCounter, 1);
            assert.strictEqual(queue.size, 0); // has been cleared

            const p2 = queue.queue(task);
            await p2;
            assert.strictEqual(workCounter, 2);
        });

        test('clear and drain (1)', async function () {
            const queue = new async.Queue();

            let workCounter = 0;
            const task = async () => {
                await async.timeout(0);
                workCounter++;
                queue.clear(); // CLEAR HERE
            };

            const p0 = Event.toPromise(queue.onDrained);
            const p1 = queue.queue(task);

            await p1;
            await p0; // expect drain to fire because a task was running
            assert.strictEqual(workCounter, 1);
            queue.dispose();
        });

        test('clear and drain (2)', function () {
            const queue = new async.Queue();

            let didFire = false;
            const d = queue.onDrained(() => {
                didFire = true;
            });

            queue.clear();

            assert.strictEqual(didFire, false); // no work, no drain!
            d.dispose();
            queue.dispose();
        });

        test('drain timing', async function () {
            const queue = new async.Queue();

            const logicClock = new (class {
                private time = 0;
                tick() {
                    return this.time++;
                }
            })();

            let didDrainTime = 0;
            let didFinishTime1 = 0;
            let didFinishTime2 = 0;
            const d = queue.onDrained(() => {
                didDrainTime = logicClock.tick();
            });

            const p1 = queue.queue(() => {
                // await async.timeout(10);
                didFinishTime1 = logicClock.tick();
                return Promise.resolve();
            });

            const p2 = queue.queue(async () => {
                await async.timeout(10);
                didFinishTime2 = logicClock.tick();
            });

            await Promise.all([p1, p2]);

            assert.strictEqual(didFinishTime1, 0);
            assert.strictEqual(didFinishTime2, 1);
            assert.strictEqual(didDrainTime, 2);

            d.dispose();
            queue.dispose();
        });

        test('drain event is send only once', async function () {
            const queue = new async.Queue();

            let drainCount = 0;
            const d = queue.onDrained(() => {
                drainCount++;
            });
            Promise.resolve(queue.queue(async () => {})).catch(onUnexpectedError);
            Promise.resolve(queue.queue(async () => {})).catch(onUnexpectedError);
            Promise.resolve(queue.queue(async () => {})).catch(onUnexpectedError);
            Promise.resolve(queue.queue(async () => {})).catch(onUnexpectedError);
            assert.strictEqual(drainCount, 0);
            assert.strictEqual(queue.size, 4);

            await queue.whenIdle();

            assert.strictEqual(drainCount, 1);

            d.dispose();
            queue.dispose();
        });

        test('order is kept', function () {
            return runWithFakedTimers({}, () => {
                const queue = new async.Queue();

                const res: number[] = [];

                const f1 = () => Promise.resolve(true).then(() => res.push(1));
                const f2 = () => async.timeout(10).then(() => res.push(2));
                const f3 = () => Promise.resolve(true).then(() => res.push(3));
                const f4 = () => async.timeout(20).then(() => res.push(4));
                const f5 = () => async.timeout(0).then(() => res.push(5));

                Promise.resolve(queue.queue(f1)).catch(onUnexpectedError);
                Promise.resolve(queue.queue(f2)).catch(onUnexpectedError);
                Promise.resolve(queue.queue(f3)).catch(onUnexpectedError);
                Promise.resolve(queue.queue(f4)).catch(onUnexpectedError);
                return queue.queue(f5).then(() => {
                    assert.strictEqual(res[0], 1);
                    assert.strictEqual(res[1], 2);
                    assert.strictEqual(res[2], 3);
                    assert.strictEqual(res[3], 4);
                    assert.strictEqual(res[4], 5);
                });
            });
        });

        test('errors bubble individually but not cause stop', function () {
            const queue = new async.Queue();

            const res: number[] = [];
            let error = false;

            const f1 = () => Promise.resolve(true).then(() => res.push(1));
            const f2 = () => async.timeout(10).then(() => res.push(2));
            const f3 = () => Promise.resolve(true).then(() => Promise.reject(new Error('error')));
            const f4 = () => async.timeout(20).then(() => res.push(4));
            const f5 = () => async.timeout(0).then(() => res.push(5));

            Promise.resolve(queue.queue(f1)).catch(onUnexpectedError);
            Promise.resolve(queue.queue(f2)).catch(onUnexpectedError);
            queue.queue(f3).then(undefined, () => (error = true));
            Promise.resolve(queue.queue(f4)).catch(onUnexpectedError);
            return queue.queue(f5).then(() => {
                assert.strictEqual(res[0], 1);
                assert.strictEqual(res[1], 2);
                assert.ok(error);
                assert.strictEqual(res[2], 4);
                assert.strictEqual(res[3], 5);
            });
        });

        test('order is kept (chained)', function () {
            const queue = new async.Queue();

            const res: number[] = [];

            const f1 = () => Promise.resolve(true).then(() => res.push(1));
            const f2 = () => async.timeout(10).then(() => res.push(2));
            const f3 = () => Promise.resolve(true).then(() => res.push(3));
            const f4 = () => async.timeout(20).then(() => res.push(4));
            const f5 = () => async.timeout(0).then(() => res.push(5));

            return queue.queue(f1).then(() => {
                return queue.queue(f2).then(() => {
                    return queue.queue(f3).then(() => {
                        return queue.queue(f4).then(() => {
                            return queue.queue(f5).then(() => {
                                assert.strictEqual(res[0], 1);
                                assert.strictEqual(res[1], 2);
                                assert.strictEqual(res[2], 3);
                                assert.strictEqual(res[3], 4);
                                assert.strictEqual(res[4], 5);
                            });
                        });
                    });
                });
            });
        });

        test('events', async function () {
            const queue = new async.Queue();

            let drained = false;
            const onDrained = Event.toPromise(queue.onDrained).then(() => (drained = true));

            const res: number[] = [];

            const f1 = () => async.timeout(10).then(() => res.push(2));
            const f2 = () => async.timeout(20).then(() => res.push(4));
            const f3 = () => async.timeout(0).then(() => res.push(5));

            const q1 = queue.queue(f1);
            const q2 = queue.queue(f2);
            Promise.resolve(queue.queue(f3)).catch(onUnexpectedError);

            q1.then(() => {
                assert.ok(!drained);
                q2.then(() => {
                    assert.ok(!drained);
                }).catch(onUnexpectedError);
            }).catch(onUnexpectedError);

            await onDrained;
            assert.ok(drained);
        });
    });

    suite('ResourceQueue', () => {
        test('waits for work added on another resource and supports a second drain cycle', async () => {
            const queue = new async.ResourceQueue();
            const first = new async.DeferredPromise<void>();
            const second = new async.DeferredPromise<void>();
            const a = URI.file('/a');
            const b = URI.file('/b');
            const running = queue.queueFor(a, () => first.p);
            let drained = false;
            const waiting = queue.whenDrained().then(() => { drained = true; });

            const concurrent = queue.queueFor(b, () => second.p);
            await first.complete();
            await running;

            assert.strictEqual(queue.queueSize(a), 0);
            assert.strictEqual(queue.queueSize(b), 1);
            assert.strictEqual(drained, false);
            await second.complete();
            await Promise.all([concurrent, waiting]);
            assert.strictEqual(drained, true);

            const next = queue.queueFor(a, async () => { throw new Error('write failed'); });
            await Promise.all([assert.rejects(next, /write failed/), queue.whenDrained()]);
            assert.strictEqual(queue.queueSize(a), 0);
            queue.dispose();
        });

        test('simple', async function () {
            const queue = new async.ResourceQueue();

            await queue.whenDrained(); // returns immediately since empty

            let done1 = false;
            Promise.resolve(
                queue.queueFor(URI.file('/some/path'), () =>
                    async.asPromise(() => {
                        done1 = true;
                    })
                )
            ).catch(onUnexpectedError);
            await queue.whenDrained(); // returns immediately since no work scheduled
            assert.strictEqual(done1, true);

            let done2 = false;
            Promise.resolve(
                queue.queueFor(URI.file('/some/other/path'), () =>
                    async.asPromise(() => {
                        done2 = true;
                    })
                )
            ).catch(onUnexpectedError);
            await queue.whenDrained(); // returns immediately since no work scheduled
            assert.strictEqual(done2, true);

            // schedule some work
            const w1 = new async.DeferredPromise<void>();
            Promise.resolve(queue.queueFor(URI.file('/some/path'), () => w1.p)).catch(onUnexpectedError);

            let drained = false;
            queue
                .whenDrained()
                .then(() => (drained = true))
                .catch(onUnexpectedError);
            assert.strictEqual(drained, false);
            await w1.complete();
            await async.timeout(0);
            assert.strictEqual(drained, true);

            // schedule some work
            const w2 = new async.DeferredPromise<void>();
            const w3 = new async.DeferredPromise<void>();
            Promise.resolve(queue.queueFor(URI.file('/some/path'), () => w2.p)).catch(onUnexpectedError);
            Promise.resolve(queue.queueFor(URI.file('/some/other/path'), () => w3.p)).catch(onUnexpectedError);

            drained = false;
            queue
                .whenDrained()
                .then(() => (drained = true))
                .catch(onUnexpectedError);

            queue.dispose();
            await async.timeout(0);
            assert.strictEqual(drained, true);
        });
    });

    suite('retry', () => {
        test('success case', async () => {
            return runWithFakedTimers({ useFakeTimers: true }, async () => {
                let counter = 0;

                const res = await async.retry(
                    () => {
                        counter++;
                        if (counter < 2) {
                            return Promise.reject(new Error('fail'));
                        }

                        return Promise.resolve(true);
                    },
                    10,
                    3
                );

                assert.strictEqual(res, true);
            });
        });

        test('error case', async () => {
            return runWithFakedTimers({ useFakeTimers: true }, async () => {
                const expectedError = new Error('fail');
                try {
                    await async.retry(
                        () => {
                            return Promise.reject(expectedError);
                        },
                        10,
                        3
                    );
                } catch (error) {
                    assert.strictEqual(error, error);
                }
            });
        });
    });

    suite('TaskSequentializer', () => {
        test('execution basics', async function () {
            const sequentializer = new async.TaskSequentializer();

            assert.ok(!sequentializer.isRunning());
            assert.ok(!sequentializer.hasQueued());
            assert.ok(!sequentializer.isRunning(2323));
            assert.ok(!sequentializer.running);

            // pending removes itself after done
            await sequentializer.run(1, Promise.resolve());
            assert.ok(!sequentializer.isRunning());
            assert.ok(!sequentializer.isRunning(1));
            assert.ok(!sequentializer.running);
            assert.ok(!sequentializer.hasQueued());

            // pending removes itself after done (use async.timeout)
            Promise.resolve(sequentializer.run(2, async.timeout(1))).catch(onUnexpectedError);
            assert.ok(sequentializer.isRunning());
            assert.ok(sequentializer.isRunning(2));
            assert.ok(!sequentializer.hasQueued());
            assert.strictEqual(sequentializer.isRunning(1), false);
            assert.ok(sequentializer.running);

            await async.timeout(2);
            assert.strictEqual(sequentializer.isRunning(), false);
            assert.strictEqual(sequentializer.isRunning(2), false);
            assert.ok(!sequentializer.running);
        });

        test('executing and queued (finishes instantly)', async function () {
            const sequentializer = new async.TaskSequentializer();

            let pendingDone = false;
            sequentializer
                .run(
                    1,
                    async.timeout(1).then(() => {
                        pendingDone = true;
                    })
                )
                .catch(onUnexpectedError);

            // queued finishes instantly
            let queuedDone = false;
            const res = sequentializer.queue(() =>
                Promise.resolve(null).then(() => {
                    queuedDone = true;
                })
            );

            assert.ok(sequentializer.hasQueued());

            await res;
            assert.ok(pendingDone);
            assert.ok(queuedDone);
            assert.ok(!sequentializer.hasQueued());
        });

        test('executing and queued (finishes after timeout)', async function () {
            const sequentializer = new async.TaskSequentializer();

            let pendingDone = false;
            sequentializer
                .run(
                    1,
                    async.timeout(1).then(() => {
                        pendingDone = true;
                    })
                )
                .catch(onUnexpectedError);

            // queued finishes after async.timeout
            let queuedDone = false;
            const res = sequentializer.queue(() =>
                async.timeout(1).then(() => {
                    queuedDone = true;
                })
            );

            await res;
            assert.ok(pendingDone);
            assert.ok(queuedDone);
            assert.ok(!sequentializer.hasQueued());
        });

        test('join (without executing or queued)', async function () {
            const sequentializer = new async.TaskSequentializer();

            await sequentializer.join();
            assert.ok(!sequentializer.hasQueued());
        });

        test('join (without queued)', async function () {
            const sequentializer = new async.TaskSequentializer();

            let pendingDone = false;
            sequentializer
                .run(
                    1,
                    async.timeout(1).then(() => {
                        pendingDone = true;
                    })
                )
                .catch(onUnexpectedError);

            await sequentializer.join();
            assert.ok(pendingDone);
            assert.ok(!sequentializer.isRunning());
        });

        test('join (with executing and queued)', async function () {
            const sequentializer = new async.TaskSequentializer();

            let pendingDone = false;
            sequentializer
                .run(
                    1,
                    async.timeout(1).then(() => {
                        pendingDone = true;
                    })
                )
                .catch(onUnexpectedError);

            // queued finishes after async.timeout
            let queuedDone = false;
            sequentializer
                .queue(() =>
                    async.timeout(1).then(() => {
                        queuedDone = true;
                    })
                )
                .catch(onUnexpectedError);

            await sequentializer.join();
            assert.ok(pendingDone);
            assert.ok(queuedDone);
            assert.ok(!sequentializer.isRunning());
            assert.ok(!sequentializer.hasQueued());
        });

        test('executing and multiple queued (last one wins)', async function () {
            const sequentializer = new async.TaskSequentializer();

            let pendingDone = false;
            sequentializer
                .run(
                    1,
                    async.timeout(1).then(() => {
                        pendingDone = true;
                    })
                )
                .catch(onUnexpectedError);

            // queued finishes after async.timeout
            let firstDone = false;
            const firstRes = sequentializer.queue(() =>
                async.timeout(2).then(() => {
                    firstDone = true;
                })
            );

            let secondDone = false;
            const secondRes = sequentializer.queue(() =>
                async.timeout(3).then(() => {
                    secondDone = true;
                })
            );

            let thirdDone = false;
            const thirdRes = sequentializer.queue(() =>
                async.timeout(4).then(() => {
                    thirdDone = true;
                })
            );

            await Promise.all([firstRes, secondRes, thirdRes]);
            assert.ok(pendingDone);
            assert.ok(!firstDone);
            assert.ok(!secondDone);
            assert.ok(thirdDone);
        });

        test('cancel executing', function () {
            const sequentializer = new async.TaskSequentializer();
            const ctsTimeout = store.add(new CancellationTokenSource());

            let pendingCancelled = false;
            const timeout = async.timeout(1, ctsTimeout.token);
            Promise.resolve(sequentializer.run(1, timeout, () => (pendingCancelled = true))).catch(onUnexpectedError);
            sequentializer.cancelRunning();

            assert.ok(pendingCancelled);
            ctsTimeout.cancel();
        });
    });

    suite('disposableTimeout', () => {
        test('handler only success', async () => {
            let cb = false;
            const t = async.disposableTimeout(() => (cb = true));

            await async.timeout(0);

            assert.strictEqual(cb, true);

            t.dispose();
        });

        test('handler only cancel', async () => {
            let cb = false;
            const t = async.disposableTimeout(() => (cb = true));
            t.dispose();

            await async.timeout(0);

            assert.strictEqual(cb, false);
        });

        test('store managed success', async () => {
            let cb = false;
            const s = new DisposableStore();
            async.disposableTimeout(() => (cb = true), 0, s);

            await async.timeout(0);

            assert.strictEqual(cb, true);

            s.dispose();
        });

        test('store managed cancel via disposable', async () => {
            let cb = false;
            const s = new DisposableStore();
            const t = async.disposableTimeout(() => (cb = true), 0, s);
            t.dispose();

            await async.timeout(0);

            assert.strictEqual(cb, false);

            s.dispose();
        });

        test('store managed cancel via store', async () => {
            let cb = false;
            const s = new DisposableStore();
            async.disposableTimeout(() => (cb = true), 0, s);
            s.dispose();

            await async.timeout(0);

            assert.strictEqual(cb, false);
        });
    });

    test('raceCancellation', async () => {
        const cts = store.add(new CancellationTokenSource());
        const ctsTimeout = store.add(new CancellationTokenSource());

        let triggered = false;
        const timeout = async.timeout(100, ctsTimeout.token);
        const p = async.raceCancellation(
            timeout.then(() => (triggered = true)),
            cts.token
        );
        cts.cancel();

        await p;

        assert.ok(!triggered);
        ctsTimeout.cancel();
    });

    test('raceTimeout', async () => {
        const cts = store.add(new CancellationTokenSource());

        // timeout wins
        let timedout = false;
        let triggered = false;

        const ctsTimeout1 = store.add(new CancellationTokenSource());
        const timeout1 = async.timeout(100, ctsTimeout1.token);
        const p1 = async.raceTimeout(
            timeout1.then(() => (triggered = true)),
            1,
            () => (timedout = true)
        );
        cts.cancel();

        await p1;

        assert.ok(!triggered);
        assert.strictEqual(timedout, true);
        ctsTimeout1.cancel();

        // promise wins
        timedout = false;

        const ctsTimeout2 = store.add(new CancellationTokenSource());
        const timeout2 = async.timeout(1, ctsTimeout2.token);
        const p2 = async.raceTimeout(
            timeout2.then(() => (triggered = true)),
            100,
            () => (timedout = true)
        );
        cts.cancel();

        await p2;

        assert.ok(triggered);
        assert.strictEqual(timedout, false);
        ctsTimeout2.cancel();
    });

    test('SequencerByKey', async () => {
        const s = new async.SequencerByKey<string>();

        const r1 = await s.queue('key1', () => Promise.resolve('hello'));
        assert.strictEqual(r1, 'hello');

        await s
            .queue('key2', () => Promise.reject(new Error('failed')))
            .then(
                () => {
                    throw new Error('should not be resolved');
                },
                (err: unknown) => {
                    assert.ok(err instanceof Error);
                    assert.strictEqual(err.message, 'failed');
                }
            );

        // Still works after a queued promise is rejected
        const r3 = await s.queue('key2', () => Promise.resolve('hello'));
        assert.strictEqual(r3, 'hello');
    });

    test('IntervalCounter', () => {
        let now = 0;
        const counter = new async.IntervalCounter(5, () => now);

        assert.strictEqual(counter.increment(), 1);
        assert.strictEqual(counter.increment(), 2);
        assert.strictEqual(counter.increment(), 3);

        now = 10;

        assert.strictEqual(counter.increment(), 1);
        assert.strictEqual(counter.increment(), 2);
        assert.strictEqual(counter.increment(), 3);
    });

    suite('DeferredPromise', () => {
        test('resolves', async () => {
            const deferred = new async.DeferredPromise<number>();
            assert.strictEqual(deferred.isResolved, false);
            void deferred.complete(42);
            assert.strictEqual(await deferred.p, 42);
            assert.strictEqual(deferred.isResolved, true);
        });

        test('rejects', async () => {
            const deferred = new async.DeferredPromise<number>();
            assert.strictEqual(deferred.isRejected, false);
            const err = new Error('oh no!');
            void deferred.error(err);
            await assert.rejects(deferred.p, (error: unknown) => error === err);
            assert.strictEqual(deferred.isRejected, true);
        });

        test('cancels', async () => {
            const deferred = new async.DeferredPromise<number>();
            assert.strictEqual(deferred.isRejected, false);
            void deferred.cancel();
            await assert.rejects(deferred.p, { name: 'Canceled' });
            assert.strictEqual(deferred.isRejected, true);
        });

        test('retains the original settled value', async () => {
            const deferred = new async.DeferredPromise<number>();
            assert.strictEqual(deferred.isResolved, false);
            assert.strictEqual(deferred.value, undefined);

            void deferred.complete(42);
            assert.strictEqual(await deferred.p, 42);
            assert.strictEqual(deferred.value, 42);
            assert.strictEqual(deferred.isResolved, true);

            void deferred.complete(-1);
            assert.strictEqual(await deferred.p, 42);
            assert.strictEqual(deferred.value, 42);
            assert.strictEqual(deferred.isResolved, true);
        });
    });

    suite('Promises.settled', () => {
        test('retains a falsy rejection while waiting for later failures', async () => {
            const first = new async.DeferredPromise<number>();
            const last = new async.DeferredPromise<number>();
            const result = async.Promises.settled([last.p, first.p]);
            await first.error(0);
            await last.error(new Error('later'));
            await result.then(
                () => assert.fail('expected rejection'),
                (error: unknown) => assert.strictEqual(error, 0)
            );
        });
        test('resolves', async () => {
            const p1 = Promise.resolve(1);
            const p2 = async.timeout(1).then(() => 2);
            const p3 = async.timeout(2).then(() => 3);

            const result = await async.Promises.settled<number>([p1, p2, p3]);

            assert.strictEqual(result.length, 3);
            assert.deepStrictEqual(result[0], 1);
            assert.deepStrictEqual(result[1], 2);
            assert.deepStrictEqual(result[2], 3);
        });

        test('resolves in order', async () => {
            const p1 = async.timeout(2).then(() => 1);
            const p2 = async.timeout(1).then(() => 2);
            const p3 = Promise.resolve(3);

            const result = await async.Promises.settled<number>([p1, p2, p3]);

            assert.strictEqual(result.length, 3);
            assert.deepStrictEqual(result[0], 1);
            assert.deepStrictEqual(result[1], 2);
            assert.deepStrictEqual(result[2], 3);
        });

        test('rejects with first error but handles all promises (all errors)', async () => {
            const first = new async.DeferredPromise<number>();
            void first.error(1);
            const p1 = first.p;

            let p2Handled = false;
            const p2Error = new Error('2');
            const p2 = async.timeout(1).then(() => {
                p2Handled = true;
                throw p2Error;
            });

            let p3Handled = false;
            const p3Error = new Error('3');
            const p3 = async.timeout(2).then(() => {
                p3Handled = true;
                throw p3Error;
            });

            let error: unknown;
            try {
                await async.Promises.settled<number>([p1, p2, p3]);
            } catch (e) {
                error = e;
            }

            assert.strictEqual(error, 1);
            assert.notStrictEqual(error, p2Error);
            assert.notStrictEqual(error, p3Error);
            assert.ok(p2Handled);
            assert.ok(p3Handled);
        });

        test('rejects with first error but handles all promises (1 error)', async () => {
            const p1 = Promise.resolve(1);

            let p2Handled = false;
            const p2Error = new Error('2');
            const p2 = async.timeout(1).then(() => {
                p2Handled = true;
                throw p2Error;
            });

            let p3Handled = false;
            const p3 = async.timeout(2).then(() => {
                p3Handled = true;
                return 3;
            });

            let error: unknown;
            try {
                await async.Promises.settled<number>([p1, p2, p3]);
            } catch (e) {
                error = e;
            }

            assert.strictEqual(error, p2Error);
            assert.ok(p2Handled);
            assert.ok(p3Handled);
        });
    });

    suite('Promises.withAsyncBody', () => {
        test('basics', async () => {
            const p1 = async.Promises.withAsyncBody((resolve, _reject) =>
                async.asPromise(() => {
                    resolve(1);
                })
            );

            const p2 = async.Promises.withAsyncBody((resolve, reject) =>
                async.asPromise(() => {
                    reject(new Error('error'));
                })
            );

            const p3 = async.Promises.withAsyncBody((_resolve, _reject) => {
                return Promise.reject(new Error('error'));
            });

            const r1 = await p1;
            assert.strictEqual(r1, 1);

            await assert.rejects(p2, Error);
            await assert.rejects(p3, Error);
        });
    });

    suite('AsyncIterableProducer', () => {
        test('emitOne produces single values', async () => {
            const producer = new async.AsyncIterableProducer<number>((emitter) => {
                emitter.emitOne(1);
                emitter.emitOne(2);
                emitter.emitOne(3);
            });

            const result: number[] = [];
            for await (const item of producer) {
                result.push(item);
            }

            assert.deepStrictEqual(result, [1, 2, 3]);
        });

        test('emitMany produces multiple values', async () => {
            const producer = new async.AsyncIterableProducer<number>((emitter) => {
                emitter.emitMany([1, 2, 3]);
                emitter.emitMany([4, 5]);
            });

            const result: number[] = [];
            for await (const item of producer) {
                result.push(item);
            }

            assert.deepStrictEqual(result, [1, 2, 3, 4, 5]);
        });

        test('mixed emitOne and emitMany', async () => {
            const producer = new async.AsyncIterableProducer<number>((emitter) => {
                emitter.emitOne(1);
                emitter.emitMany([2, 3]);
                emitter.emitOne(4);
            });

            const result: number[] = [];
            for await (const item of producer) {
                result.push(item);
            }

            assert.deepStrictEqual(result, [1, 2, 3, 4]);
        });

        test('async executor with emitOne', async () => {
            const producer = new async.AsyncIterableProducer<number>(async (emitter) => {
                emitter.emitOne(1);
                await async.timeout(1);
                emitter.emitOne(2);
                await async.timeout(1);
                emitter.emitOne(3);
            });

            const result: number[] = [];
            for await (const item of producer) {
                result.push(item);
            }

            assert.deepStrictEqual(result, [1, 2, 3]);
        });

        test('async executor with emitMany', async () => {
            const producer = new async.AsyncIterableProducer<number>(async (emitter) => {
                emitter.emitMany([1, 2]);
                await async.timeout(1);
                emitter.emitMany([3, 4]);
            });

            const result: number[] = [];
            for await (const item of producer) {
                result.push(item);
            }

            assert.deepStrictEqual(result, [1, 2, 3, 4]);
        });

        test('reject with error', async () => {
            const expectedError = new Error('test error');
            const producer = new async.AsyncIterableProducer<number>((emitter) => {
                emitter.emitOne(1);
                emitter.reject(expectedError);
            });

            const result: number[] = [];
            let caughtError: Error | undefined;

            try {
                for await (const item of producer) {
                    result.push(item);
                }
            } catch (error) {
                caughtError = error as Error;
            }

            assert.deepStrictEqual(result, [1]);
            assert.strictEqual(caughtError, expectedError);
        });

        test('async executor throws error', async () => {
            const expectedError = new Error('executor error');
            const producer = new async.AsyncIterableProducer<number>((emitter) =>
                async.asPromise(() => {
                    emitter.emitOne(1);
                    throw expectedError;
                })
            );

            const result: number[] = [];
            let caughtError: Error | undefined;

            try {
                for await (const item of producer) {
                    result.push(item);
                }
            } catch (error) {
                caughtError = error as Error;
            }

            assert.deepStrictEqual(result, [1]);
            assert.strictEqual(caughtError, expectedError);
        });

        test('empty producer', async () => {
            const producer = new async.AsyncIterableProducer<number>((_emitter) => {
                // Don't emit anything
            });

            const result: number[] = [];
            for await (const item of producer) {
                result.push(item);
            }

            assert.deepStrictEqual(result, []);
        });

        test('async executor resolves without emitting', async () => {
            const producer = new async.AsyncIterableProducer<number>(async (_emitter) => {
                await async.timeout(1);
                // Don't emit anything
            });

            const result: number[] = [];
            for await (const item of producer) {
                result.push(item);
            }

            assert.deepStrictEqual(result, []);
        });

        test('multiple iterators on same producer', async () => {
            const producer = new async.AsyncIterableProducer<number>((emitter) => {
                emitter.emitMany([1, 2, 3]);
            });

            // First iterator should consume all values
            const result1: number[] = [];
            for await (const item of producer) {
                result1.push(item);
            }

            // Second iterator should not see any values (already consumed)
            const result2: number[] = [];
            for await (const item of producer) {
                result2.push(item);
            }

            assert.deepStrictEqual(result1, [1, 2, 3]);
            assert.deepStrictEqual(result2, []);
        });

        test('concurrent iteration', async () => {
            const producer = new async.AsyncIterableProducer<number>(async (emitter) => {
                emitter.emitOne(1);
                await async.timeout(1);
                emitter.emitOne(2);
                await async.timeout(1);
                emitter.emitOne(3);
            });

            const iterator1 = producer[Symbol.asyncIterator]();
            const iterator2 = producer[Symbol.asyncIterator]();

            // Both iterators share the same underlying producer
            const first1 = await iterator1.next();
            const first2 = await iterator2.next();
            const second1 = await iterator1.next();
            const second2 = await iterator2.next();

            // Since they share the same producer, values are consumed in order
            assert.strictEqual(first1.value, 1);
            assert.strictEqual(first2.value, 2);
            assert.strictEqual(second1.value, 3);
            assert.strictEqual(second2.done, true);
        });

        test('executor with promise return value', async () => {
            const producer = new async.AsyncIterableProducer<number>((emitter) => {
                emitter.emitOne(1);
                emitter.emitOne(2);
                return Promise.resolve();
            });

            const result: number[] = [];
            for await (const item of producer) {
                result.push(item);
            }

            assert.deepStrictEqual(result, [1, 2]);
        });

        test('executor with non-promise return value', async () => {
            const producer = new async.AsyncIterableProducer<number>((emitter) => {
                emitter.emitOne(1);
                emitter.emitOne(2);
                return 'some value';
            });

            const result: number[] = [];
            for await (const item of producer) {
                result.push(item);
            }

            assert.deepStrictEqual(result, [1, 2]);
        });

        test('emitMany with empty array', async () => {
            const producer = new async.AsyncIterableProducer<number>((emitter) => {
                emitter.emitOne(1);
                emitter.emitMany([]);
                emitter.emitOne(2);
            });

            const result: number[] = [];
            for await (const item of producer) {
                result.push(item);
            }

            assert.deepStrictEqual(result, [1, 2]);
        });

        test('reject immediately without emitting', async () => {
            const expectedError = new Error('immediate error');
            const producer = new async.AsyncIterableProducer<number>((emitter) => {
                emitter.reject(expectedError);
            });

            let caughtError: Error | undefined;
            try {
                for await (const _item of producer) {
                    assert.fail('Should not iterate when rejected immediately');
                }
            } catch (error) {
                caughtError = error as Error;
            }

            assert.strictEqual(caughtError, expectedError);
        });

        test('string values', async () => {
            const producer = new async.AsyncIterableProducer<string>((emitter) => {
                emitter.emitOne('hello');
                emitter.emitMany(['world', 'test']);
            });

            const result: string[] = [];
            for await (const item of producer) {
                result.push(item);
            }

            assert.deepStrictEqual(result, ['hello', 'world', 'test']);
        });

        test('object values', async () => {
            interface TestObject {
                id: number;
                name: string;
            }

            const producer = new async.AsyncIterableProducer<TestObject>((emitter) => {
                emitter.emitOne({ id: 1, name: 'first' });
                emitter.emitMany([
                    { id: 2, name: 'second' },
                    { id: 3, name: 'third' }
                ]);
            });

            const result: TestObject[] = [];
            for await (const item of producer) {
                result.push(item);
            }

            assert.deepStrictEqual(result, [
                { id: 1, name: 'first' },
                { id: 2, name: 'second' },
                { id: 3, name: 'third' }
            ]);
        });

        async function collect(source: AsyncIterable<number>) {
            const values: number[] = [];
            for await (const value of source) {
                values.push(value);
            }
            return values;
        }

        test('tee - both iterators receive all values', async () => {
            async function* source() {
                yield Promise.resolve(1);
                yield Promise.resolve(2);
                yield Promise.resolve(3);
            }
            const branches = async.AsyncIterableProducer.tee(source());
            assert.deepStrictEqual(await Promise.all(branches.map(collect)), [
                [1, 2, 3],
                [1, 2, 3]
            ]);
        });

        test('tee - sequential consumption', async () => {
            const [first, second] = async.AsyncIterableProducer.tee(async.AsyncIterableProducer.fromArray([1, 2, 3]));
            assert.deepStrictEqual(await collect(first), [1, 2, 3]);
            assert.deepStrictEqual(await collect(second), [1, 2, 3]);
        });

        test('tee - empty source', async () => {
            const branches = async.AsyncIterableProducer.tee(async.AsyncIterableProducer.fromArray<number>([]));
            assert.deepStrictEqual(await Promise.all(branches.map(collect)), [[], []]);
        });

        for (const synchronous of [true, false]) {
            test(`tee - both branches drain values before a ${synchronous ? 'synchronous throw' : 'rejected promise'}`, async () => {
                const error = new Error('source error');
                const source = new async.AsyncIterableProducer<number>((emitter) => {
                    emitter.emitMany([1, 2]);
                    if (synchronous) {
                        throw error;
                    }
                    return Promise.reject(error);
                });
                const branches = async.AsyncIterableProducer.tee(source);
                await Promise.all(
                    branches.map(async (branch) => {
                        const iterator = branch[Symbol.asyncIterator]();
                        assert.deepStrictEqual(await iterator.next(), { value: 1, done: false });
                        assert.deepStrictEqual(await iterator.next(), { value: 2, done: false });
                        await assert.rejects(iterator.next(), (reason) => reason === error);
                    })
                );
            });
        }
    });

});
