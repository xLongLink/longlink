/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { DeferredPromise } from '@vswork/core/common/async.js';
import { VSBuffer } from '@vswork/core/common/buffer.js';
import { CancellationToken, CancellationTokenSource } from '@vswork/core/common/cancellation.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { IMessagePassingProtocol } from '@vswork/core/parts/ipc/common/ipc.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import {
    ProxyIdentifier,
    SerializableObjectWithBuffers
} from '../../../../../../src/vs/workbench/services/extensions/common/proxyIdentifier.js';
import { RPCProtocol } from '../../../../../../src/vs/workbench/services/extensions/common/rpcProtocol.js';

suite('RPCProtocol', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    class MessagePassingProtocol implements IMessagePassingProtocol {
        private _pair?: MessagePassingProtocol;

        private readonly _onMessage = new Emitter<VSBuffer>();
        public readonly onMessage: Event<VSBuffer> = this._onMessage.event;

        public setPair(other: MessagePassingProtocol) {
            this._pair = other;
        }

        public send(buffer: VSBuffer): void {
            Promise.resolve()
                .then(() => {
                    this._pair!._onMessage.fire(buffer);
                })
                .catch(onUnexpectedError);
        }
    }

    function isBufferPayload(
        value: unknown
    ): value is SerializableObjectWithBuffers<{ string: string; buff: VSBuffer }> {
        if (!(value instanceof SerializableObjectWithBuffers)) return false;
        const data: unknown = value.value;
        return (
            !!data &&
            typeof data === 'object' &&
            'string' in data &&
            typeof data.string === 'string' &&
            'buff' in data &&
            data.buff instanceof VSBuffer
        );
    }
    let delegate: (a1: unknown, a2: unknown) => unknown;
    let bProxy: BClass;
    let bProtocol: RPCProtocol;
    class BClass {
        $m(a1: unknown, a2: unknown): Promise<unknown> {
            return Promise.resolve(delegate.call(null, a1, a2));
        }
    }

    setup(() => {
        const a_protocol = new MessagePassingProtocol();
        const b_protocol = new MessagePassingProtocol();
        a_protocol.setPair(b_protocol);
        b_protocol.setPair(a_protocol);

        const A = disposables.add(new RPCProtocol(a_protocol));
        bProtocol = disposables.add(new RPCProtocol(b_protocol));

        const bIdentifier = new ProxyIdentifier<BClass>('bb');
        const bInstance = new BClass();
        bProtocol.set(bIdentifier, bInstance);
        bProxy = A.getProxy(bIdentifier);
    });

    test('simple call', function (done) {
        delegate = (a1, a2) => {
            assert.ok(typeof a1 === 'number' && typeof a2 === 'number');
            return a1 + a2;
        };
        bProxy.$m(4, 1).then((res) => {
            assert.strictEqual(res, 5);
            done(null);
        }, done);
    });

    test('simple call without result', function (done) {
        delegate = () => {};
        bProxy.$m(4, 1).then((res) => {
            assert.strictEqual(res, undefined);
            done(null);
        }, done);
    });

    test('passing buffer as argument', function (done) {
        delegate = (a1, a2) => {
            assert.ok(typeof a2 === 'number');
            assert.ok(a1 instanceof VSBuffer);
            return a1.buffer[a2];
        };
        const b = VSBuffer.alloc(4);
        b.buffer[0] = 1;
        b.buffer[1] = 2;
        b.buffer[2] = 3;
        b.buffer[3] = 4;
        bProxy.$m(b, 2).then((res) => {
            assert.strictEqual(res, 3);
            done(null);
        }, done);
    });

    test('returning a buffer', function (done) {
        delegate = () => {
            const b = VSBuffer.alloc(4);
            b.buffer[0] = 1;
            b.buffer[1] = 2;
            b.buffer[2] = 3;
            b.buffer[3] = 4;
            return b;
        };
        bProxy.$m(4, 1).then((res) => {
            assert.ok(res instanceof VSBuffer);
            assert.strictEqual(res.buffer[0], 1);
            assert.strictEqual(res.buffer[1], 2);
            assert.strictEqual(res.buffer[2], 3);
            assert.strictEqual(res.buffer[3], 4);
            done(null);
        }, done);
    });

    test('cancelling a call via CancellationToken before', function (done) {
        delegate = (a1, a2) => {
            assert.ok(typeof a1 === 'number' && typeof a2 === 'number');
            return a1 + a2;
        };
        const p = bProxy.$m(4, CancellationToken.Cancelled);
        p.then(
            (_res) => {
                assert.fail('should not receive result');
            },
            (_err) => {
                assert.ok(true);
                done(null);
            }
        );
    });

    test('passing CancellationToken.None', function (done) {
        delegate = (a1, token) => {
            assert.ok(CancellationToken.isCancellationToken(token));
            assert.ok(typeof a1 === 'number');
            return a1 + 1;
        };
        bProxy.$m(4, CancellationToken.None).then((res) => {
            assert.strictEqual(res, 5);
            done(null);
        }, done);
    });

    test('cancelling a call via CancellationToken quickly', function (done) {
        // this is an implementation which, when cancellation is triggered, will return 7
        delegate = (a1, token) => {
            assert.ok(CancellationToken.isCancellationToken(token));
            return new Promise((resolve, _reject) => {
                const disposable = token.onCancellationRequested((_e) => {
                    disposable.dispose();
                    resolve(7);
                });
            });
        };
        const tokenSource = new CancellationTokenSource();
        const p = bProxy.$m(4, tokenSource.token);
        p.then(
            (res) => {
                assert.strictEqual(res, 7);
            },
            (_err) => {
                assert.fail('should not receive error');
            }
        ).finally(done);
        tokenSource.cancel();
    });

    test('releases cancellation handler when the invoked call does not settle', async function () {
        let resolveRemoteToken!: (token: CancellationToken) => void;
        const remoteToken = new Promise<CancellationToken>((resolve) => {
            resolveRemoteToken = resolve;
        });
        delegate = (_a1, token) => {
            assert.ok(CancellationToken.isCancellationToken(token));
            resolveRemoteToken(token);
            return new Promise(() => {});
        };

        const tokenSource = disposables.add(new CancellationTokenSource());
        void bProxy.$m(4, tokenSource.token);
        const token = await remoteToken;
        const cancellationRequested = new Promise<void>((resolve) => {
            disposables.add(token.onCancellationRequested(() => resolve()));
        });
        tokenSource.cancel();
        await cancellationRequested;

        const handlers: unknown = Reflect.get(bProtocol, '_cancelInvokedHandlers');
        assert.ok(handlers instanceof Map);
        assert.strictEqual(handlers.size, 0);
    });

    test('does not track uncancellable calls that do not settle', async function () {
        let resolveInvoked!: () => void;
        const invoked = new Promise<void>((resolve) => {
            resolveInvoked = resolve;
        });
        delegate = () => {
            resolveInvoked();
            return new Promise(() => {});
        };

        void bProxy.$m(4, 1);
        await invoked;

        const handlers: unknown = Reflect.get(bProtocol, '_cancelInvokedHandlers');
        assert.ok(handlers instanceof Map);
        assert.strictEqual(handlers.size, 0);
    });

    test('throwing an error', async () => {
        delegate = () => {
            throw new Error('nope');
        };
        await assert.rejects(bProxy.$m(4, 1), { message: 'nope' });
    });

    for (const reason of [undefined, { what: 'what' }]) {
        test(`non-Error RPC rejection preserves ${JSON.stringify(reason)} (#72798)`, async () => {
            delegate = () => {
                const response = new DeferredPromise<void>();
                void response.error(reason);
                return response.p;
            };
            await bProxy.$m(4, 1).then(
                () => assert.fail('unexpected success'),
                (error: unknown) => assert.deepStrictEqual(error, reason)
            );
        });
    }

    test('issue #60450: Converting circular structure to JSON', async () => {
        delegate = () => {
            const circular: { self?: object } = {};
            circular.self = circular;
            return circular;
        };
        assert.strictEqual(await bProxy.$m(4, 1), null);
    });

    test('undefined arguments arrive as null', function () {
        delegate = (a1: unknown, a2: unknown) => {
            assert.strictEqual(typeof a1, 'undefined');
            assert.strictEqual(a2, null);
            return 7;
        };
        return bProxy.$m(undefined, null).then((res) => {
            assert.strictEqual(res, 7);
        });
    });

    test('issue #81424: SerializeRequest should throw if an argument can not be serialized', () => {
        const badObject: { loop?: object } = {};
        badObject.loop = badObject;

        assert.throws(() => {
            Promise.resolve(bProxy.$m(badObject, '2')).catch(onUnexpectedError);
        });
    });

    test('SerializableObjectWithBuffers is correctly transferred', function (done) {
        delegate = (a1) => {
            assert.ok(isBufferPayload(a1));
            return new SerializableObjectWithBuffers({ string: a1.value.string + ' world', buff: a1.value.buff });
        };

        const b = VSBuffer.alloc(4);
        b.buffer[0] = 1;
        b.buffer[1] = 2;
        b.buffer[2] = 3;
        b.buffer[3] = 4;

        bProxy.$m(new SerializableObjectWithBuffers({ string: 'hello', buff: b }), undefined).then((res) => {
            assert.ok(isBufferPayload(res));
            assert.strictEqual(res.value.string, 'hello world');

            assert.ok(res.value.buff instanceof VSBuffer);

            const bufferValues = Array.from(res.value.buff.buffer);

            assert.strictEqual(bufferValues[0], 1);
            assert.strictEqual(bufferValues[1], 2);
            assert.strictEqual(bufferValues[2], 3);
            assert.strictEqual(bufferValues[3], 4);
            done(null);
        }, done);
    });
});
