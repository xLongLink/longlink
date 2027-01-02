/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Emitter } from '@/base/common/event.js';
import {
    DisposableSet,
    DisposableStore,
    DisposableTracker,
    dispose,
    IDisposable,
    markAsSingleton,
    ReferenceCollection,
    thenIfNotDisposed,
    toDisposable
} from '@/base/common/lifecycle.js';
import { ensureNoDisposablesAreLeakedInTestSuite, throwIfDisposablesAreLeaked } from '@web/tests/editor/core/common/utils.js';

class Disposable implements IDisposable {
    isDisposed = false;
    dispose() {
        this.isDisposed = true;
    }
}

// Leaks are allowed here since we test lifecycle stuff:
suite('Lifecycle', () => {
    test('cleanup runs once even when it reenters disposal and throws', () => {
        let calls = 0;
        const resource = toDisposable(() => {
            calls++;
            resource.dispose();
            throw new Error('cleanup failed');
        });

        assert.throws(() => resource.dispose(), /cleanup failed/);
        resource.dispose();

        assert.strictEqual(calls, 1);
    });

    test('dispose single disposable', () => {
        const disposable = new Disposable();

        assert(!disposable.isDisposed);

        dispose(disposable);

        assert(disposable.isDisposed);
    });

    test('dispose disposable array', () => {
        const disposable = new Disposable();
        const disposable2 = new Disposable();

        assert(!disposable.isDisposed);
        assert(!disposable2.isDisposed);

        dispose([disposable, disposable2]);

        assert(disposable.isDisposed);
        assert(disposable2.isDisposed);
    });

    test('dispose disposables', () => {
        const disposable = new Disposable();
        const disposable2 = new Disposable();

        assert(!disposable.isDisposed);
        assert(!disposable2.isDisposed);

        dispose(disposable);
        dispose(disposable2);

        assert(disposable.isDisposed);
        assert(disposable2.isDisposed);
    });

    test('dispose array should dispose all if a child throws on dispose', () => {
        const disposedValues = new Set<number>();

        let thrownError: unknown;
        try {
            dispose([
                toDisposable(() => {
                    disposedValues.add(1);
                }),
                toDisposable(() => {
                    throw new Error('I am error');
                }),
                toDisposable(() => {
                    disposedValues.add(3);
                })
            ]);
        } catch (e) {
            thrownError = e;
        }

        assert.ok(disposedValues.has(1));
        assert.ok(disposedValues.has(3));
        assert.ok(thrownError instanceof Error);
        assert.strictEqual(thrownError.message, 'I am error');
    });

    test('dispose array should rethrow composite error if multiple entries throw on dispose', () => {
        const disposedValues = new Set<number>();

        let thrownError: unknown;
        try {
            dispose([
                toDisposable(() => {
                    disposedValues.add(1);
                }),
                toDisposable(() => {
                    throw new Error('I am error 1');
                }),
                toDisposable(() => {
                    throw new Error('I am error 2');
                }),
                toDisposable(() => {
                    disposedValues.add(4);
                })
            ]);
        } catch (e) {
            thrownError = e;
        }

        assert.ok(disposedValues.has(1));
        assert.ok(disposedValues.has(4));
        assert.ok(thrownError instanceof AggregateError);
        assert.strictEqual(thrownError.errors.length, 2);
        assert.ok(thrownError instanceof AggregateError);
        const err0: unknown = thrownError.errors[0];
        assert.ok(err0 instanceof Error);
        assert.strictEqual(err0.message, 'I am error 1');
        assert.ok(thrownError instanceof AggregateError);
        const err1: unknown = thrownError.errors[1];
        assert.ok(err1 instanceof Error);
        assert.strictEqual(err1.message, 'I am error 2');
    });

    test('Action bar has broken accessibility #100273', function () {
        const array = [{ dispose() {} }, { dispose() {} }];
        const array2 = dispose(array);

        assert.strictEqual(array.length, 2);
        assert.strictEqual(array2.length, 0);
        assert.ok(array !== array2);

        const set = new Set<IDisposable>([{ dispose() {} }, { dispose() {} }]);
        const setValues = set.values();
        const setValues2 = dispose(setValues);
        assert.ok(setValues === setValues2);
    });
});

suite('DisposableTracker', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('does not format stacks while tracking, disposing, or excluding singletons', () => {
        const tracker = new DisposableTracker();
        const source = new Error();
        let stackReads = 0;
        Object.defineProperty(source, 'stack', {
            get: () => {
                stackReads++;
                return 'Error\n    at allocation (test.js:1:1)';
            }
        });

        const disposed = new Disposable();
        const singleton = new Disposable();
        const child = new Disposable();
        tracker.trackDisposable(disposed, source);
        tracker.trackDisposable(disposed, source);
        tracker.trackDisposable(singleton, source);
        tracker.trackDisposable(child, source);
        tracker.setParent(child, singleton);
        const initiallyTracked = tracker.getTrackedDisposables();

        disposed.dispose();
        tracker.markAsDisposed(disposed);
        tracker.markAsSingleton(singleton);

        assert.deepStrictEqual(
            {
                initiallyTracked,
                tracked: tracker.getTrackedDisposables(),
                leaks: tracker.computeLeakingDisposables(),
                stackReads
            },
            { initiallyTracked: [disposed, singleton, child], tracked: [], leaks: undefined, stackReads: 0 }
        );
    });

    test('formats allocation stacks when reporting leaks', () => {
        const tracker = new DisposableTracker();
        const source = new Error();
        let stackReads = 0;
        Object.defineProperty(source, 'stack', {
            get: () => {
                stackReads++;
                return 'Error\n    at allocation (test.js:1:1)';
            }
        });
        const disposable = new Disposable();
        tracker.trackDisposable(disposable, source);
        const readsBeforeReporting = stackReads;
        const result = tracker.computeLeakingDisposables();

        assert.deepStrictEqual(
            {
                readsBeforeReporting,
                formatted: stackReads > 0,
                leaks: result?.leaks.map((leak) => leak.value),
                hasAllocationSite: result?.details.includes('at allocation (test.js:1:1)')
            },
            { readsBeforeReporting: 0, formatted: true, leaks: [disposable], hasAllocationSite: true }
        );
    });

    test('retains the original allocation site when tracking a disposable again', () => {
        const tracker = new DisposableTracker();
        const disposable = new Disposable();
        function originalAllocationSite(): void {
            tracker.trackDisposable(disposable);
        }
        originalAllocationSite();
        tracker.trackDisposable(disposable);

        assert.deepStrictEqual(
            {
                leaks: tracker.getTrackedDisposables(),
                hasOriginalSite: tracker.computeLeakingDisposables()?.details.includes('originalAllocationSite')
            },
            { leaks: [disposable], hasOriginalSite: true }
        );
    });
});

suite('DisposableStore', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('dispose should call all child disposes even if a child throws on dispose', () => {
        const disposedValues = new Set<number>();

        const store = new DisposableStore();
        store.add(
            toDisposable(() => {
                disposedValues.add(1);
            })
        );
        store.add(
            toDisposable(() => {
                throw new Error('I am error');
            })
        );
        store.add(
            toDisposable(() => {
                disposedValues.add(3);
            })
        );

        let thrownError: unknown;
        try {
            store.dispose();
        } catch (e) {
            thrownError = e;
        }

        assert.ok(disposedValues.has(1));
        assert.ok(disposedValues.has(3));
        assert.ok(thrownError instanceof Error);
        assert.strictEqual(thrownError.message, 'I am error');
    });

    test('dispose should throw composite error if multiple children throw on dispose', () => {
        const disposedValues = new Set<number>();

        const store = new DisposableStore();
        store.add(
            toDisposable(() => {
                disposedValues.add(1);
            })
        );
        store.add(
            toDisposable(() => {
                throw new Error('I am error 1');
            })
        );
        store.add(
            toDisposable(() => {
                throw new Error('I am error 2');
            })
        );
        store.add(
            toDisposable(() => {
                disposedValues.add(4);
            })
        );

        let thrownError: unknown;
        try {
            store.dispose();
        } catch (e) {
            thrownError = e;
        }

        assert.ok(disposedValues.has(1));
        assert.ok(disposedValues.has(4));
        assert.ok(thrownError instanceof AggregateError);
        assert.strictEqual(thrownError.errors.length, 2);
        assert.ok(thrownError instanceof AggregateError);
        const err0: unknown = thrownError.errors[0];
        assert.ok(err0 instanceof Error);
        assert.strictEqual(err0.message, 'I am error 1');
        assert.ok(thrownError instanceof AggregateError);
        const err1: unknown = thrownError.errors[1];
        assert.ok(err1 instanceof Error);
        assert.strictEqual(err1.message, 'I am error 2');
    });

    test('delete should evict and dispose of the disposables', () => {
        const disposedValues = new Set<number>();
        const disposables: IDisposable[] = [
            toDisposable(() => {
                disposedValues.add(1);
            }),
            toDisposable(() => {
                disposedValues.add(2);
            })
        ];

        const store = new DisposableStore();
        store.add(disposables[0]);
        store.add(disposables[1]);

        store.delete(disposables[0]);

        assert.ok(disposedValues.has(1));
        assert.ok(!disposedValues.has(2));

        store.dispose();

        assert.ok(disposedValues.has(1));
        assert.ok(disposedValues.has(2));
    });

    test('deleteAndLeak should evict and not dispose of the disposables', () => {
        const disposedValues = new Set<number>();
        const disposables: IDisposable[] = [
            toDisposable(() => {
                disposedValues.add(1);
            }),
            toDisposable(() => {
                disposedValues.add(2);
            })
        ];

        const store = new DisposableStore();
        store.add(disposables[0]);
        store.add(disposables[1]);

        store.deleteAndLeak(disposables[0]);

        assert.ok(!disposedValues.has(1));
        assert.ok(!disposedValues.has(2));

        store.dispose();

        assert.ok(!disposedValues.has(1));
        assert.ok(disposedValues.has(2));

        disposables[0].dispose();
    });
});

suite('DisposableSet', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('dispose should dispose all values and mark as disposed', () => {
        const disposedValues = new Set<number>();

        const set = new DisposableSet<IDisposable>();
        set.add(
            toDisposable(() => {
                disposedValues.add(1);
            })
        );
        set.add(
            toDisposable(() => {
                disposedValues.add(2);
            })
        );
        set.add(
            toDisposable(() => {
                disposedValues.add(3);
            })
        );

        assert.strictEqual(set.size, 3);

        set.dispose();

        assert.ok(disposedValues.has(1));
        assert.ok(disposedValues.has(2));
        assert.ok(disposedValues.has(3));
        assert.strictEqual(set.size, 0);
    });

    test('dispose should call all child disposes even if a child throws on dispose', () => {
        const disposedValues = new Set<number>();

        const set = new DisposableSet<IDisposable>();
        set.add(
            toDisposable(() => {
                disposedValues.add(1);
            })
        );
        set.add(
            toDisposable(() => {
                throw new Error('I am error');
            })
        );
        set.add(
            toDisposable(() => {
                disposedValues.add(3);
            })
        );

        let thrownError: unknown;
        try {
            set.dispose();
        } catch (e) {
            thrownError = e;
        }

        assert.ok(disposedValues.has(1));
        assert.ok(disposedValues.has(3));
        assert.ok(thrownError instanceof Error);
        assert.strictEqual(thrownError.message, 'I am error');
    });

    test('clearAndDisposeAll should dispose values but not mark as disposed', () => {
        const disposedValues = new Set<number>();

        const set = new DisposableSet<IDisposable>();
        const d1 = toDisposable(() => {
            disposedValues.add(1);
        });
        set.add(d1);

        set.clearAndDisposeAll();

        assert.ok(disposedValues.has(1));
        assert.strictEqual(set.size, 0);

        // Can still add new values
        const d2 = toDisposable(() => {
            disposedValues.add(2);
        });
        set.add(d2);
        assert.strictEqual(set.size, 1);

        set.dispose();
        assert.ok(disposedValues.has(2));
    });

    test('has should return true if value exists', () => {
        const set = new DisposableSet<IDisposable>();
        const d = toDisposable(() => {});
        set.add(d);

        const other = toDisposable(() => {});
        assert.ok(set.has(d));
        assert.ok(!set.has(other));

        set.dispose();
        other.dispose();
    });

    test('deleteAndDispose should remove and dispose the value', () => {
        const disposedValues = new Set<number>();

        const set = new DisposableSet<IDisposable>();
        const d1 = toDisposable(() => {
            disposedValues.add(1);
        });
        const d2 = toDisposable(() => {
            disposedValues.add(2);
        });
        set.add(d1);
        set.add(d2);

        set.deleteAndDispose(d1);

        assert.ok(disposedValues.has(1));
        assert.ok(!disposedValues.has(2));
        assert.strictEqual(set.size, 1);
        assert.ok(!set.has(d1));
        assert.ok(set.has(d2));

        set.dispose();
        assert.ok(disposedValues.has(2));
    });

    test('deleteAndLeak should remove but not dispose the value', () => {
        const disposedValues = new Set<number>();

        const set = new DisposableSet<IDisposable>();
        const d1 = toDisposable(() => {
            disposedValues.add(1);
        });
        const d2 = toDisposable(() => {
            disposedValues.add(2);
        });
        set.add(d1);
        set.add(d2);

        const leaked = set.deleteAndLeak(d1);

        assert.strictEqual(leaked, d1);
        assert.ok(!disposedValues.has(1));
        assert.ok(!disposedValues.has(2));
        assert.strictEqual(set.size, 1);

        set.dispose();

        assert.ok(!disposedValues.has(1));
        assert.ok(disposedValues.has(2));

        // Caller is responsible for disposing
        d1.dispose();
    });

    test('deleteAndLeak should return undefined if value not in set', () => {
        const set = new DisposableSet<IDisposable>();
        const d = toDisposable(() => {});

        const leaked = set.deleteAndLeak(d);

        assert.strictEqual(leaked, undefined);

        set.dispose();
        d.dispose();
    });

    test('values should iterate over all values', () => {
        const set = new DisposableSet<IDisposable>();
        const d1 = toDisposable(() => {});
        const d2 = toDisposable(() => {});
        set.add(d1);
        set.add(d2);

        const values = [...set.values()];
        assert.strictEqual(values.length, 2);
        assert.ok(values.includes(d1));
        assert.ok(values.includes(d2));

        set.dispose();
    });

    test('Symbol.iterator should allow for-of iteration', () => {
        const set = new DisposableSet<IDisposable>();
        const d1 = toDisposable(() => {});
        const d2 = toDisposable(() => {});
        set.add(d1);
        set.add(d2);

        const values: IDisposable[] = [];
        for (const v of set) {
            values.push(v);
        }

        assert.strictEqual(values.length, 2);
        assert.ok(values.includes(d1));
        assert.ok(values.includes(d2));

        set.dispose();
    });
});

suite('Reference Collection', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    class Collection extends ReferenceCollection<number> {
        private _count = 0;
        get count() {
            return this._count;
        }
        protected createReferencedObject(key: string): number {
            this._count++;
            return key.length;
        }
        protected destroyReferencedObject(_key: string, _object: number): void {
            this._count--;
        }
    }

    test('simple', () => {
        const collection = new Collection();

        const ref1 = collection.acquire('test');
        assert(ref1);
        assert.strictEqual(ref1.object, 4);
        assert.strictEqual(collection.count, 1);
        ref1.dispose();
        assert.strictEqual(collection.count, 0);

        const ref2 = collection.acquire('test');
        const ref3 = collection.acquire('test');
        assert.strictEqual(ref2.object, ref3.object);
        assert.strictEqual(collection.count, 1);

        const ref4 = collection.acquire('monkey');
        assert.strictEqual(ref4.object, 6);
        assert.strictEqual(collection.count, 2);

        ref2.dispose();
        assert.strictEqual(collection.count, 2);

        ref3.dispose();
        assert.strictEqual(collection.count, 1);

        ref4.dispose();
        assert.strictEqual(collection.count, 0);
    });
});

suite('No Leakage Utilities', () => {
    suite('throwIfDisposablesAreLeaked', () => {
        test('throws if an event subscription is not cleaned up', () => {
            const eventEmitter = new Emitter();

            assert.throws(() => {
                throwIfDisposablesAreLeaked(() => {
                    eventEmitter.event(() => {
                        // noop
                    });
                }, false);
            }, /undisposed disposables/);
        });

        test('throws if a disposable is not disposed', () => {
            assert.throws(() => {
                throwIfDisposablesAreLeaked(() => {
                    new DisposableStore();
                }, false);
            }, /undisposed disposables/);
        });

        test('does not throw if all event subscriptions are cleaned up', () => {
            const eventEmitter = new Emitter();
            throwIfDisposablesAreLeaked(() => {
                eventEmitter
                    .event(() => {
                        // noop
                    })
                    .dispose();
            });
        });

        test('does not throw if all disposables are disposed', () => {
            // This disposable is reported before the test and not tracked.
            toDisposable(() => {});

            throwIfDisposablesAreLeaked(() => {
                // This disposable is marked as singleton
                markAsSingleton(toDisposable(() => {}));

                // These disposables are also marked as singleton
                const disposableStore = new DisposableStore();
                disposableStore.add(toDisposable(() => {}));
                markAsSingleton(disposableStore);

                toDisposable(() => {}).dispose();
            });
        });
    });

    suite('ensureNoDisposablesAreLeakedInTest', () => {
        ensureNoDisposablesAreLeakedInTestSuite();

        test('Basic Test', () => {
            toDisposable(() => {}).dispose();
        });
    });

    suite('thenIfNotDisposed', () => {
        const store = ensureNoDisposablesAreLeakedInTestSuite();

        test('normal case', async () => {
            let called = false;
            store.add(
                thenIfNotDisposed(Promise.resolve(123), (result: number) => {
                    assert.strictEqual(result, 123);
                    called = true;
                })
            );

            await new Promise((resolve) => {
                setTimeout(resolve, 0);
            });
            assert.strictEqual(called, true);
        });

        test('disposed before promise resolves', async () => {
            let called = false;
            const disposable = thenIfNotDisposed(Promise.resolve(123), () => {
                called = true;
            });

            disposable.dispose();
            await new Promise((resolve) => {
                setTimeout(resolve, 0);
            });
            assert.strictEqual(called, false);
        });
    });
});
