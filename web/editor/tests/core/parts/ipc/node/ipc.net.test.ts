/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { createHash } from 'crypto';
import { EventEmitter, once } from 'events';
import { mkdtemp, rmdir } from 'fs/promises';
import * as http from 'http';
import { connect, createServer, Server, Socket } from 'net';
import { tmpdir } from 'os';

import sinon from 'sinon';
import { WebSocket } from 'ws';

import { timeout } from '../../../../../src/vs/base/common/async.js';
import { VSBuffer } from '../../../../../src/vs/base/common/buffer.js';
import { Event } from '../../../../../src/vs/base/common/event.js';
import { Disposable, toDisposable } from '../../../../../src/vs/base/common/lifecycle.js';
import { basename, dirname, join } from '../../../../../src/vs/base/common/path.js';
import { consumeStream } from '../../../../../src/vs/base/common/stream.js';
import {
    ILoadEstimator,
    PersistentProtocol,
    Protocol,
    ProtocolConstants,
    SocketTimeoutReason
} from '../../../../../src/vs/base/parts/ipc/common/ipc.net.js';
import {
    createRandomIPCHandle,
    createStaticIPCHandle,
    NodeSocket,
    upgradeToISocket
} from '../../../../../src/vs/base/parts/ipc/node/ipc.net.js';
import { flakySuite } from '../../../common/testUtils.js';
import { runWithFakedTimers } from '../../../common/timeTravelScheduler.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../common/utils.js';

suite('WebSocket IPC upgrade', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    for (const compression of [true, false]) {
        test(`forwards fragmented binary messages with compression ${compression ? 'enabled' : 'disabled'}`, async () => {
            const server = http.createServer();
            server.on('upgrade', (request, socket, head) => {
                assert(socket instanceof Socket);
                upgradeToISocket(
                    request,
                    socket,
                    head,
                    { debugLabel: 'test', disableWebSocketCompression: !compression },
                    (connection) => {
                        store.add(connection);
                        store.add(connection.onData((data) => connection.write(data)));
                    }
                );
            });
            server.listen(0, '127.0.0.1');
            await once(server, 'listening');
            const address = server.address();
            assert(address && typeof address !== 'string');
            const client = new WebSocket(`ws://127.0.0.1:${address.port}`);
            try {
                await once(client, 'open');
                assert.strictEqual(client.extensions.includes('permessage-deflate'), compression);
                const reply = once(client, 'message');
                client.send(Buffer.alloc(65536, 0xff), { fin: false });
                client.send(Buffer.from([1, 2, 3]));
                const bytes: unknown = (await reply)[0];
                assert.deepStrictEqual(bytes, Buffer.concat([Buffer.alloc(65536, 0xff), Buffer.from([1, 2, 3])]));
            } finally {
                client.terminate();
                server.close();
            }
        });
    }
});

class MessageStream extends Disposable {
    private _currentComplete: ((data: VSBuffer) => void) | null;
    private _messages: VSBuffer[];

    constructor(x: Protocol | PersistentProtocol) {
        super();
        this._currentComplete = null;
        this._messages = [];
        this._register(
            x.onMessage((data) => {
                this._messages.push(data);
                this._trigger();
            })
        );
    }

    private _trigger(): void {
        if (!this._currentComplete) {
            return;
        }
        if (this._messages.length === 0) {
            return;
        }
        const complete = this._currentComplete;
        const msg = this._messages.shift()!;

        this._currentComplete = null;
        complete(msg);
    }

    public waitForOne(): Promise<VSBuffer> {
        return new Promise<VSBuffer>((complete) => {
            this._currentComplete = complete;
            this._trigger();
        });
    }
}

class EtherStream extends Socket {
    constructor(
        private readonly _ether: Ether,
        private readonly _name: 'a' | 'b'
    ) {
        super();
    }

    override _write(data: Buffer, _encoding: BufferEncoding, callback: (err?: Error | null) => void): void {
        if (!Buffer.isBuffer(data)) {
            throw new Error(`Invalid data`);
        }
        this._ether.write(this._name, data);
        callback();
    }

    override destroy(): this {
        // Reconnection tests reuse the same endpoint after disposing its wrapper.
        return this;
    }
}

class Ether {
    private readonly _a: EtherStream;
    private readonly _b: EtherStream;

    private _ab: Buffer[];
    private _ba: Buffer[];

    public get a(): Socket {
        return this._a;
    }

    public get b(): Socket {
        return this._b;
    }

    constructor(private readonly _wireLatency = 0) {
        this._a = new EtherStream(this, 'a');
        this._b = new EtherStream(this, 'b');
        this._ab = [];
        this._ba = [];
    }

    public write(from: 'a' | 'b', data: Buffer): void {
        setTimeout(() => {
            if (from === 'a') {
                this._ab.push(data);
            } else {
                this._ba.push(data);
            }

            setTimeout(() => this._deliver(), 0);
        }, this._wireLatency);
    }

    private _deliver(): void {
        if (this._ab.length > 0) {
            const data = Buffer.concat(this._ab);
            this._ab.length = 0;
            this._b.emit('data', data);
            setTimeout(() => this._deliver(), 0);
            return;
        }

        if (this._ba.length > 0) {
            const data = Buffer.concat(this._ba);
            this._ba.length = 0;
            this._a.emit('data', data);
            setTimeout(() => this._deliver(), 0);
        }
    }
}

suite('IPC, Socket Protocol', () => {
    const ds = ensureNoDisposablesAreLeakedInTestSuite();

    let ether: Ether;

    setup(() => {
        ether = new Ether();
    });

    test('read/write', async () => {
        const a = new Protocol(new NodeSocket(ether.a));
        const b = new Protocol(new NodeSocket(ether.b));
        const bMessages = new MessageStream(b);

        a.send(VSBuffer.fromString('foobarfarboo'));
        const msg1 = await bMessages.waitForOne();
        assert.strictEqual(msg1.toString(), 'foobarfarboo');

        const buffer = VSBuffer.alloc(1);
        buffer.writeUInt8(123, 0);
        a.send(buffer);
        const msg2 = await bMessages.waitForOne();
        assert.strictEqual(msg2.readUInt8(0), 123);

        bMessages.dispose();
        a.dispose();
        b.dispose();
    });

    test('read/write, object data', async () => {
        const a = new Protocol(new NodeSocket(ether.a));
        const b = new Protocol(new NodeSocket(ether.b));
        const bMessages = new MessageStream(b);

        const data = { pi: Math.PI, foo: 'bar', more: true, data: 'Hello World'.split('') };

        a.send(VSBuffer.fromString(JSON.stringify(data)));
        const msg = await bMessages.waitForOne();
        assert.deepStrictEqual(JSON.parse(msg.toString()), data);

        bMessages.dispose();
        a.dispose();
        b.dispose();
    });

    test('issue #211462: destroy socket after end timeout', () => {
        const socket = new EventEmitter();
        Object.assign(socket, { destroy: () => socket.emit('close') });
        const protocol = ds.add(new Protocol(new NodeSocket(socket as Socket)));

        const disposed = sinon.stub();
        const timers = sinon.useFakeTimers();

        ds.add(toDisposable(() => timers.restore()));
        ds.add(protocol.onDidDispose(disposed));

        socket.emit('end');
        assert.ok(!disposed.called);
        timers.tick(29_999);
        assert.ok(!disposed.called);
        timers.tick(1);
        assert.ok(disposed.called);
    });

    test('dispose(false) detaches listeners without destroying the socket', () => {
        let destroyed = false;
        const socket = new EventEmitter();
        Object.assign(socket, {
            destroy: () => {
                destroyed = true;
            }
        });

        const nodeSocket = new NodeSocket(socket as Socket);
        nodeSocket.dispose(false);

        assert.deepStrictEqual(
            {
                destroyed,
                errorListeners: socket.listenerCount('error'),
                closeListeners: socket.listenerCount('close'),
                endListeners: socket.listenerCount('end')
            },
            { destroyed: false, errorListeners: 0, closeListeners: 0, endListeners: 0 }
        );
    });
});

suite('PersistentProtocol reconnection', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('acks get piggybacked with messages', async () => {
        const ether = new Ether();
        const a = new PersistentProtocol({ socket: new NodeSocket(ether.a) });
        const aMessages = new MessageStream(a);
        const b = new PersistentProtocol({ socket: new NodeSocket(ether.b) });
        const bMessages = new MessageStream(b);

        a.send(VSBuffer.fromString('a1'));
        assert.strictEqual(a.unacknowledgedCount, 1);
        assert.strictEqual(b.unacknowledgedCount, 0);

        a.send(VSBuffer.fromString('a2'));
        assert.strictEqual(a.unacknowledgedCount, 2);
        assert.strictEqual(b.unacknowledgedCount, 0);

        a.send(VSBuffer.fromString('a3'));
        assert.strictEqual(a.unacknowledgedCount, 3);
        assert.strictEqual(b.unacknowledgedCount, 0);

        const a1 = await bMessages.waitForOne();
        assert.strictEqual(a1.toString(), 'a1');
        assert.strictEqual(a.unacknowledgedCount, 3);
        assert.strictEqual(b.unacknowledgedCount, 0);

        const a2 = await bMessages.waitForOne();
        assert.strictEqual(a2.toString(), 'a2');
        assert.strictEqual(a.unacknowledgedCount, 3);
        assert.strictEqual(b.unacknowledgedCount, 0);

        const a3 = await bMessages.waitForOne();
        assert.strictEqual(a3.toString(), 'a3');
        assert.strictEqual(a.unacknowledgedCount, 3);
        assert.strictEqual(b.unacknowledgedCount, 0);

        b.send(VSBuffer.fromString('b1'));
        assert.strictEqual(a.unacknowledgedCount, 3);
        assert.strictEqual(b.unacknowledgedCount, 1);

        const b1 = await aMessages.waitForOne();
        assert.strictEqual(b1.toString(), 'b1');
        assert.strictEqual(a.unacknowledgedCount, 0);
        assert.strictEqual(b.unacknowledgedCount, 1);

        a.send(VSBuffer.fromString('a4'));
        assert.strictEqual(a.unacknowledgedCount, 1);
        assert.strictEqual(b.unacknowledgedCount, 1);

        const b2 = await bMessages.waitForOne();
        assert.strictEqual(b2.toString(), 'a4');
        assert.strictEqual(a.unacknowledgedCount, 1);
        assert.strictEqual(b.unacknowledgedCount, 0);

        aMessages.dispose();
        bMessages.dispose();
        a.dispose();
        b.dispose();
    });

    test('ack gets sent after a while', async () => {
        await runWithFakedTimers({ useFakeTimers: true, maxTaskCount: 100 }, async () => {
            const loadEstimator: ILoadEstimator = { hasHighLoad: () => false };
            const ether = new Ether();
            const aSocket = new NodeSocket(ether.a);
            const a = new PersistentProtocol({ socket: aSocket, loadEstimator });
            const aMessages = new MessageStream(a);
            const bSocket = new NodeSocket(ether.b);
            const b = new PersistentProtocol({ socket: bSocket, loadEstimator });
            const bMessages = new MessageStream(b);

            // send one message A -> B
            a.send(VSBuffer.fromString('a1'));
            assert.strictEqual(a.unacknowledgedCount, 1);
            assert.strictEqual(b.unacknowledgedCount, 0);
            const a1 = await bMessages.waitForOne();
            assert.strictEqual(a1.toString(), 'a1');
            assert.strictEqual(a.unacknowledgedCount, 1);
            assert.strictEqual(b.unacknowledgedCount, 0);

            // wait for ack to arrive B -> A
            await timeout(2 * ProtocolConstants.AcknowledgeTime);
            assert.strictEqual(a.unacknowledgedCount, 0);
            assert.strictEqual(b.unacknowledgedCount, 0);

            aMessages.dispose();
            bMessages.dispose();
            a.dispose();
            b.dispose();
        });
    });

    test('messages that are never written to a socket should not cause an ack timeout', async () => {
        await runWithFakedTimers({ useFakeTimers: true, useSetImmediate: true, maxTaskCount: 1000 }, async () => {
            // Date.now() in fake timers starts at 0, which is very inconvenient
            // since we want to test exactly that a certain field is not initialized with Date.now()
            // As a workaround we wait such that Date.now() starts producing more realistic values
            await timeout(60 * 60 * 1000);

            const loadEstimator: ILoadEstimator = { hasHighLoad: () => false };
            const ether = new Ether();
            const aSocket = new NodeSocket(ether.a);
            const a = new PersistentProtocol({ socket: aSocket, loadEstimator, sendKeepAlive: false });
            const aMessages = new MessageStream(a);
            const bSocket = new NodeSocket(ether.b);
            const b = new PersistentProtocol({ socket: bSocket, loadEstimator, sendKeepAlive: false });
            const bMessages = new MessageStream(b);

            // send message a1 before reconnection to get _recvAckCheck() scheduled
            a.send(VSBuffer.fromString('a1'));
            assert.strictEqual(a.unacknowledgedCount, 1);
            assert.strictEqual(b.unacknowledgedCount, 0);

            // read message a1 at B
            const a1 = await bMessages.waitForOne();
            assert.strictEqual(a1.toString(), 'a1');
            assert.strictEqual(a.unacknowledgedCount, 1);
            assert.strictEqual(b.unacknowledgedCount, 0);

            // send message b1 to send the ack for a1
            b.send(VSBuffer.fromString('b1'));
            assert.strictEqual(a.unacknowledgedCount, 1);
            assert.strictEqual(b.unacknowledgedCount, 1);

            // read message b1 at A to receive the ack for a1
            const b1 = await aMessages.waitForOne();
            assert.strictEqual(b1.toString(), 'b1');
            assert.strictEqual(a.unacknowledgedCount, 0);
            assert.strictEqual(b.unacknowledgedCount, 1);

            // begin reconnection
            aSocket.dispose();
            const aSocket2 = new NodeSocket(ether.a);
            a.beginAcceptReconnection(aSocket2, null);

            let timeoutListenerCalled = false;
            const socketTimeoutListener = a.onSocketTimeout(() => {
                timeoutListenerCalled = true;
            });

            // send message 2 during reconnection
            a.send(VSBuffer.fromString('a2'));
            assert.strictEqual(a.unacknowledgedCount, 1);
            assert.strictEqual(b.unacknowledgedCount, 1);

            // wait for scheduled _recvAckCheck() to execute
            await timeout(2 * ProtocolConstants.TimeoutTime);

            assert.strictEqual(a.unacknowledgedCount, 1);
            assert.strictEqual(b.unacknowledgedCount, 1);
            assert.strictEqual(timeoutListenerCalled, false);

            a.endAcceptReconnection();
            assert.strictEqual(timeoutListenerCalled, false);

            await timeout(2 * ProtocolConstants.TimeoutTime);
            assert.strictEqual(a.unacknowledgedCount, 0);
            assert.strictEqual(b.unacknowledgedCount, 0);
            assert.strictEqual(timeoutListenerCalled, false);

            socketTimeoutListener.dispose();
            aMessages.dispose();
            bMessages.dispose();
            a.dispose();
            b.dispose();
        });
    });

    test('acks are always sent after a reconnection', async () => {
        await runWithFakedTimers({ useFakeTimers: true, useSetImmediate: true, maxTaskCount: 1000 }, async () => {
            const loadEstimator: ILoadEstimator = { hasHighLoad: () => false };
            const wireLatency = 1000;
            const ether = new Ether(wireLatency);
            const aSocket = new NodeSocket(ether.a);
            const a = new PersistentProtocol({ socket: aSocket, loadEstimator });
            const aMessages = new MessageStream(a);
            const bSocket = new NodeSocket(ether.b);
            const b = new PersistentProtocol({ socket: bSocket, loadEstimator });
            const bMessages = new MessageStream(b);

            // send message a1 to have something unacknowledged
            a.send(VSBuffer.fromString('a1'));
            assert.strictEqual(a.unacknowledgedCount, 1);
            assert.strictEqual(b.unacknowledgedCount, 0);

            // read message a1 at B
            const a1 = await bMessages.waitForOne();
            assert.strictEqual(a1.toString(), 'a1');
            assert.strictEqual(a.unacknowledgedCount, 1);
            assert.strictEqual(b.unacknowledgedCount, 0);

            // wait for B to send an ACK message,
            // but resume before A receives it
            await timeout(ProtocolConstants.AcknowledgeTime + wireLatency / 2);
            assert.strictEqual(a.unacknowledgedCount, 1);
            assert.strictEqual(b.unacknowledgedCount, 0);

            // simulate complete reconnection
            aSocket.dispose();
            bSocket.dispose();
            const ether2 = new Ether(wireLatency);
            const aSocket2 = new NodeSocket(ether2.a);
            const bSocket2 = new NodeSocket(ether2.b);
            b.beginAcceptReconnection(bSocket2, null);
            b.endAcceptReconnection();
            a.beginAcceptReconnection(aSocket2, null);
            a.endAcceptReconnection();

            // wait for quite some time
            await timeout(2 * ProtocolConstants.AcknowledgeTime + wireLatency);
            assert.strictEqual(a.unacknowledgedCount, 0);
            assert.strictEqual(b.unacknowledgedCount, 0);

            aMessages.dispose();
            bMessages.dispose();
            a.dispose();
            b.dispose();
        });
    });

    test('onSocketTimeout is emitted at most once every 20s', async () => {
        await runWithFakedTimers({ useFakeTimers: true, useSetImmediate: true, maxTaskCount: 1000 }, async () => {
            const loadEstimator: ILoadEstimator = { hasHighLoad: () => false };
            const ether = new Ether();
            const aSocket = new NodeSocket(ether.a);
            const a = new PersistentProtocol({ socket: aSocket, loadEstimator });
            const aMessages = new MessageStream(a);
            const bSocket = new NodeSocket(ether.b);
            const b = new PersistentProtocol({ socket: bSocket, loadEstimator });
            const bMessages = new MessageStream(b);

            // never receive acks
            b.pauseSocketWriting();

            // send message a1 to have something unacknowledged
            a.send(VSBuffer.fromString('a1'));

            // wait for the first timeout to fire
            await Event.toPromise(a.onSocketTimeout);

            let timeoutFiredAgain = false;
            const timeoutListener = a.onSocketTimeout(() => {
                timeoutFiredAgain = true;
            });

            // send more messages
            a.send(VSBuffer.fromString('a2'));
            a.send(VSBuffer.fromString('a3'));

            // wait for 10s
            await timeout(ProtocolConstants.TimeoutTime / 2);

            assert.strictEqual(timeoutFiredAgain, false);

            timeoutListener.dispose();
            aMessages.dispose();
            bMessages.dispose();
            a.dispose();
            b.dispose();
        });
    });

    test('keepalive detects dead connection when no regular messages are pending', async () => {
        await runWithFakedTimers({ useFakeTimers: true, useSetImmediate: true, maxTaskCount: 1000 }, async () => {
            const loadEstimator: ILoadEstimator = { hasHighLoad: () => false };
            const ether = new Ether();
            const aSocket = new NodeSocket(ether.a);
            const a = new PersistentProtocol({ socket: aSocket, loadEstimator });
            const aMessages = new MessageStream(a);
            const bSocket = new NodeSocket(ether.b);
            const b = new PersistentProtocol({ socket: bSocket, loadEstimator });
            const bMessages = new MessageStream(b);

            // exchange a message so both sides are in a good state
            a.send(VSBuffer.fromString('a1'));
            const a1 = await bMessages.waitForOne();
            assert.strictEqual(a1.toString(), 'a1');

            // wait for ack to arrive
            await timeout(ProtocolConstants.AcknowledgeTime * 2);

            // confirm no unacknowledged messages
            assert.strictEqual(a.unacknowledgedCount, 0);

            // now kill b's ability to send anything (simulates a dead connection
            // where the remote side's keepalives stop arriving)
            b.pauseSocketWriting();

            // wait for timeout to be detected via keepalive
            const socketTimeoutEvent = await Event.toPromise(a.onSocketTimeout);

            assert.strictEqual(socketTimeoutEvent.reason, SocketTimeoutReason.KEEP_ALIVE);
            assert.ok(socketTimeoutEvent.timeSinceLastReceivedSomeData >= ProtocolConstants.TimeoutTime);
            // no regular messages were pending
            assert.strictEqual(socketTimeoutEvent.unacknowledgedMsgCount, 0);
            assert.strictEqual(socketTimeoutEvent.timeSinceOldestUnacknowledgedMsg, undefined);

            aMessages.dispose();
            bMessages.dispose();
            a.dispose();
            b.dispose();
        });
    });

    test('writing can be paused', async () => {
        await runWithFakedTimers({ useFakeTimers: true, maxTaskCount: 100 }, async () => {
            const loadEstimator: ILoadEstimator = { hasHighLoad: () => false };
            const ether = new Ether();
            const aSocket = new NodeSocket(ether.a);
            const a = new PersistentProtocol({ socket: aSocket, loadEstimator });
            const aMessages = new MessageStream(a);
            const bSocket = new NodeSocket(ether.b);
            const b = new PersistentProtocol({ socket: bSocket, loadEstimator });
            const bMessages = new MessageStream(b);

            // send one message A -> B
            a.send(VSBuffer.fromString('a1'));
            const a1 = await bMessages.waitForOne();
            assert.strictEqual(a1.toString(), 'a1');

            // ask A to pause writing
            b.sendPause();

            // send a message B -> A
            b.send(VSBuffer.fromString('b1'));
            const b1 = await aMessages.waitForOne();
            assert.strictEqual(b1.toString(), 'b1');

            // send a message A -> B (this should be blocked at A)
            a.send(VSBuffer.fromString('a2'));

            // wait a long time and check that not even acks are written
            await timeout(2 * ProtocolConstants.AcknowledgeTime);
            assert.strictEqual(a.unacknowledgedCount, 1);
            assert.strictEqual(b.unacknowledgedCount, 1);

            // ask A to resume writing
            b.sendResume();

            // check that B receives message
            const a2 = await bMessages.waitForOne();
            assert.strictEqual(a2.toString(), 'a2');

            // wait a long time and check that acks are written
            await timeout(2 * ProtocolConstants.AcknowledgeTime);
            assert.strictEqual(a.unacknowledgedCount, 0);
            assert.strictEqual(b.unacknowledgedCount, 0);

            aMessages.dispose();
            bMessages.dispose();
            a.dispose();
            b.dispose();
        });
    });
});

flakySuite('IPC, create handle', () => {
    let runtimeDir: string;
    setup(async () => {
        runtimeDir = await mkdtemp(join(tmpdir(), 'vsc-ipc-'));
    });
    teardown(async () => {
        await rmdir(runtimeDir);
    });

    test('createRandomIPCHandle', async () => {
        await testIPCHandles([createRandomIPCHandle()]);
    });

    test('createStaticIPCHandle', async () => {
        await testIPCHandles([createStaticIPCHandle(runtimeDir, 'test', '1.64.0')]);
    });

    test('createStaticIPCHandle uses XDG_RUNTIME_DIR when the portable path is too long', function () {
        if (process.platform !== 'linux') {
            this.skip();
        }

        const handle = (dir: string, portable = true) =>
            createStaticIPCHandle(dir, 'test', '1.64.0', { runtimeDir, portable });
        const short = '/portable/user-data';
        const exactLimit = '/' + 'a'.repeat(92); // 108-byte handle
        const long = '/' + 'a'.repeat(93);
        const multibyte = '/' + '\u00e9'.repeat(50);
        assert.deepStrictEqual(
            [handle(short), handle(exactLimit), dirname(handle(long)), dirname(handle(multibyte)), handle(long, false)],
            [
                join(short, '1.64-test.sock'),
                join(exactLimit, '1.64-test.sock'),
                runtimeDir,
                runtimeDir,
                join(runtimeDir, `vscode-${createHash('sha256').update(long).digest('hex').slice(0, 8)}-1.64-test.sock`)
            ]
        );
        assert.match(basename(handle(long)), /^vs-[A-Za-z0-9_-]{22}\.sock$/);
        assert.strictEqual(
            new Set([
                handle(long),
                createStaticIPCHandle(long, 'main', '1.64.0', { runtimeDir, portable: true }),
                createStaticIPCHandle(long, 'test', '1.65.0', { runtimeDir, portable: true })
            ]).size,
            3
        );
    });

    test('portable copies sharing a runtime directory route clients to their own servers', async function () {
        if (process.platform !== 'linux') {
            this.skip();
        }

        const copies = ['one', 'two'].map((copy) => join(runtimeDir, 'p'.repeat(108), copy, 'data', 'user-data'));
        const handles = () =>
            copies.map((copy) => createStaticIPCHandle(copy, 'main', '1.150.0', { runtimeDir, portable: true }));
        await testIPCHandles(handles(), handles());
    });

    test('portable fallback checks the final Linux socket path in UTF-8 bytes', function () {
        if (process.platform !== 'linux') {
            this.skip();
        }

        const directory = '/' + 'a'.repeat(120);
        const handle = (runtimeDir: string) =>
            createStaticIPCHandle(directory, 'main', '1.150.0', { runtimeDir, portable: true });
        const exactLimit = '/' + '\u00e9'.repeat(38);
        assert.strictEqual(VSBuffer.byteLength(handle(exactLimit)), 108);
        assert.throws(() => handle(`${exactLimit}a`), /108 bytes/);
    });

    async function testIPCHandles(handles: string[], clientHandles = handles): Promise<void> {
        const servers: Server[] = [];
        try {
            for (const [index, handle] of handles.entries()) {
                const server = createServer((socket) => socket.end(String(index))).listen(handle);
                await once(server, 'listening');
                servers.push(server);
            }

            const replies = await Promise.all(
                clientHandles.map((handle) =>
                    consumeStream<string>(connect(handle).setEncoding('utf8'), (chunks) => chunks.join(''))
                )
            );
            assert.deepStrictEqual(
                replies,
                handles.map((_, index) => String(index))
            );
        } finally {
            await Promise.all(servers.map((server) => server[Symbol.asyncDispose]()));
        }
    }
});
