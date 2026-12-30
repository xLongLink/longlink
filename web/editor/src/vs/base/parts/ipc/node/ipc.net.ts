/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from 'crypto';
import type * as http from 'http';
import { createRequire } from 'module';
import { createConnection, createServer, Server as NetServer, Socket } from 'net';
import type { Duplex } from 'node:stream';
import { tmpdir } from 'os';

import type { WebSocketServer } from 'ws';

import { VSBuffer } from '../../../common/buffer.js';
import { getErrorCode, onUnexpectedError } from '../../../common/errors.js';
import { Event } from '../../../common/event.js';
import { IDisposable } from '../../../common/lifecycle.js';
import { join } from '../../../common/path.js';
import { Platform, platform } from '../../../common/platform.js';
import { generateUuid } from '../../../common/uuid.js';
import { localize } from '../../../../nls.js';
import { ClientConnectionEvent, IPCServer } from '../common/ipc.js';
import {
    Client,
    ISocket,
    Protocol,
    SocketCloseEvent,
    SocketCloseEventType,
    SocketDiagnostics,
    SocketDiagnosticsEventType
} from '../common/ipc.net.js';

let webSockets: WebSocketServer | undefined;
let uncompressedWebSockets: WebSocketServer | undefined;

export function upgradeToISocket(
    req: http.IncomingMessage,
    socket: Socket,
    head: Buffer,
    {
        debugLabel,
        skipWebSocketFrames = false,
        disableWebSocketCompression = false
    }: { debugLabel: string; skipWebSocketFrames?: boolean; disableWebSocketCompression?: boolean },
    accept: (socket: NodeSocket) => void
): void {
    if (!skipWebSocketFrames) {
        // The desktop entry point imports IPC before Electron installs its node_modules.asar resolver.
        const { createWebSocketStream, WebSocketServer } = createRequire(import.meta.url)('ws') as typeof import('ws');
        const server = disableWebSocketCompression
            ? (uncompressedWebSockets ??= new WebSocketServer({ noServer: true, clientTracking: false }))
            : (webSockets ??= new WebSocketServer({ noServer: true, clientTracking: false, perMessageDeflate: true }));
        server.handleUpgrade(req, socket, head, (ws) => {
            accept(new NodeSocket(createWebSocketStream(ws), debugLabel));
        });
        return;
    }

    // Managed transports use an HTTP upgrade followed by a raw byte stream.
    if (req.headers.upgrade === undefined || req.headers.upgrade.toLowerCase() !== 'websocket') {
        socket.end('HTTP/1.1 400 Bad Request');
        return;
    }

    // https://tools.ietf.org/html/rfc6455#section-4
    const requestNonce = req.headers['sec-websocket-key'];
    const hash = createHash('sha1'); // CodeQL [SM04514] SHA1 must be used here to respect the WebSocket protocol specification
    hash.update(requestNonce + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11');
    const responseNonce = hash.digest('base64');

    const responseHeaders = [
        `HTTP/1.1 101 Switching Protocols`,
        `Upgrade: websocket`,
        `Connection: Upgrade`,
        `Sec-WebSocket-Accept: ${responseNonce}`
    ];

    socket.write(responseHeaders.join('\r\n') + '\r\n\r\n');

    // Never timeout this socket due to inactivity!
    socket.setTimeout(0);
    // Disable Nagle's algorithm
    socket.setNoDelay(true);
    if (head.length) {
        socket.unshift(head);
    }
    accept(new NodeSocket(socket, debugLabel));
}

/**
 * Maximum time to wait for a 'close' event to fire after the socket stream
 * ends. For unix domain sockets, the close event may not fire consistently
 * due to what appears to be a Node.js bug.
 *
 * @see https://github.com/microsoft/vscode/issues/211462#issuecomment-2155471996
 */
const socketEndTimeoutMs = 30_000;

export class NodeSocket implements ISocket {
    public readonly debugLabel: string;
    public readonly socket: Duplex;
    private readonly _errorListener: (err: NodeJS.ErrnoException) => void;
    private readonly _closeListener: (hadError: boolean) => void;
    private readonly _endListener: () => void;
    private _endTimeoutHandle: ReturnType<typeof setTimeout> | undefined;
    private _canWrite = true;

    public traceSocketEvent(type: SocketDiagnosticsEventType, data?: unknown): void {
        SocketDiagnostics.traceSocketEvent(this.socket, this.debugLabel, type, data);
    }

    constructor(socket: Duplex, debugLabel = '') {
        this.debugLabel = debugLabel;
        this.socket = socket;
        this.traceSocketEvent(SocketDiagnosticsEventType.Created, { type: 'NodeSocket' });
        this._errorListener = (err: NodeJS.ErrnoException) => {
            this.traceSocketEvent(SocketDiagnosticsEventType.Error, { code: err?.code, message: err?.message });
            if (err) {
                if (err.code === 'EPIPE') {
                    // An EPIPE exception at the wrong time can lead to a renderer process crash
                    // so ignore the error since the socket will fire the close event soon anyways:
                    // > https://nodejs.org/api/errors.html#errors_common_system_errors
                    // > EPIPE (Broken pipe): A write on a pipe, socket, or FIFO for which there is no
                    // > process to read the data. Commonly encountered at the net and http layers,
                    // > indicative that the remote side of the stream being written to has been closed.
                    return;
                }
                onUnexpectedError(err);
            }
        };
        this.socket.on('error', this._errorListener);

        this._closeListener = (hadError: boolean) => {
            this.traceSocketEvent(SocketDiagnosticsEventType.Close, { hadError });
            this._canWrite = false;
            if (this._endTimeoutHandle) {
                clearTimeout(this._endTimeoutHandle);
            }
        };
        this.socket.on('close', this._closeListener);

        this._endListener = () => {
            this.traceSocketEvent(SocketDiagnosticsEventType.NodeEndReceived);
            this._canWrite = false;
            this._endTimeoutHandle = setTimeout(() => socket.destroy(), socketEndTimeoutMs);
        };
        this.socket.on('end', this._endListener);
    }

    public dispose(destroySocket = true): void {
        if (this._endTimeoutHandle) {
            clearTimeout(this._endTimeoutHandle);
            this._endTimeoutHandle = undefined;
        }
        this.socket.off('error', this._errorListener);
        this.socket.off('close', this._closeListener);
        this.socket.off('end', this._endListener);
        if (destroySocket) {
            this.socket.destroy();
        }
    }

    public onData(_listener: (e: VSBuffer) => void): IDisposable {
        const listener = (buff: Buffer) => {
            this.traceSocketEvent(SocketDiagnosticsEventType.Read, buff);
            _listener(VSBuffer.wrap(buff));
        };
        this.socket.on('data', listener);
        return { dispose: () => this.socket.off('data', listener) };
    }

    public onClose(listener: (e: SocketCloseEvent) => void): IDisposable {
        const adapter = (hadError: boolean) => {
            listener({ type: SocketCloseEventType.NodeSocketCloseEvent, hadError: hadError, error: undefined });
        };
        this.socket.on('close', adapter);
        return { dispose: () => this.socket.off('close', adapter) };
    }

    public onEnd(listener: () => void): IDisposable {
        const adapter = () => {
            listener();
        };
        this.socket.on('end', adapter);
        return { dispose: () => this.socket.off('end', adapter) };
    }

    public write(buffer: VSBuffer): void {
        // return early if socket has been destroyed in the meantime
        if (this.socket.destroyed || !this._canWrite) {
            return;
        }

        // we ignore the returned value from `write` because we would have to cached the data
        // anyways and nodejs is already doing that for us:
        // > https://nodejs.org/api/stream.html#stream_writable_write_chunk_encoding_callback
        // > However, the false return value is only advisory and the writable stream will unconditionally
        // > accept and buffer chunk even if it has not been allowed to drain.
        try {
            this.traceSocketEvent(SocketDiagnosticsEventType.Write, buffer);
            this.socket.write(buffer.buffer, (err: NodeJS.ErrnoException | null | undefined) => {
                if (err) {
                    if (err.code === 'EPIPE') {
                        // An EPIPE exception at the wrong time can lead to a renderer process crash
                        // so ignore the error since the socket will fire the close event soon anyways:
                        // > https://nodejs.org/api/errors.html#errors_common_system_errors
                        // > EPIPE (Broken pipe): A write on a pipe, socket, or FIFO for which there is no
                        // > process to read the data. Commonly encountered at the net and http layers,
                        // > indicative that the remote side of the stream being written to has been closed.
                        return;
                    }
                    onUnexpectedError(err);
                }
            });
        } catch (err) {
            if (getErrorCode(err) === 'EPIPE') {
                // An EPIPE exception at the wrong time can lead to a renderer process crash
                // so ignore the error since the socket will fire the close event soon anyways:
                // > https://nodejs.org/api/errors.html#errors_common_system_errors
                // > EPIPE (Broken pipe): A write on a pipe, socket, or FIFO for which there is no
                // > process to read the data. Commonly encountered at the net and http layers,
                // > indicative that the remote side of the stream being written to has been closed.
                return;
            }
            onUnexpectedError(err);
        }
    }

    public end(): void {
        this.traceSocketEvent(SocketDiagnosticsEventType.NodeEndSent);
        this.socket.end();
    }

    public drain(): Promise<void> {
        this.traceSocketEvent(SocketDiagnosticsEventType.NodeDrainBegin);
        return new Promise<void>((resolve, _reject) => {
            if (!this.socket.writableNeedDrain) {
                this.traceSocketEvent(SocketDiagnosticsEventType.NodeDrainEnd);
                resolve();
                return;
            }
            const finished = () => {
                this.socket.off('close', finished);
                this.socket.off('end', finished);
                this.socket.off('error', finished);
                this.socket.off('timeout', finished);
                this.socket.off('drain', finished);
                this.traceSocketEvent(SocketDiagnosticsEventType.NodeDrainEnd);
                resolve();
            };
            this.socket.on('close', finished);
            this.socket.on('end', finished);
            this.socket.on('error', finished);
            this.socket.on('timeout', finished);
            this.socket.on('drain', finished);
        });
    }
}

// Read this before there's any chance it is overwritten
// Related to https://github.com/microsoft/vscode/issues/30624
export const XDG_RUNTIME_DIR = process.env['XDG_RUNTIME_DIR'];

const safeIpcPathLengths: { [platform: number]: number } = { [Platform.Linux]: 108, [Platform.Mac]: 103 };

export function createRandomIPCHandle(): string {
    const randomSuffix = generateUuid();

    // Windows: use named pipe
    if (process.platform === 'win32') {
        return `\\\\.\\pipe\\vscode-ipc-${randomSuffix}-sock`;
    }

    // Mac & Unix: Use socket file
    // Unix: Prefer XDG_RUNTIME_DIR over user data path
    const basePath = process.platform !== 'darwin' && XDG_RUNTIME_DIR ? XDG_RUNTIME_DIR : tmpdir();

    // As of Node.js 24, socket paths that exceed the
    // platform limit cause an `EINVAL` error at bind time instead of being silently
    // truncated. The suffix only needs to be unique, so trim it (while keeping enough
    // entropy) to make the path fit within the limit.
    // See https://github.com/nodejs/node/commit/75884678d7e7ef228c8f8f82b4c085258c70a823
    const limit = safeIpcPathLengths[platform];
    let suffix = randomSuffix;
    if (typeof limit === 'number') {
        const available = Math.max(0, limit - 1 - join(basePath, `vscode-ipc-.sock`).length);
        if (available < suffix.length) {
            suffix = suffix.slice(0, available);
        }
    }

    return join(basePath, `vscode-ipc-${suffix}.sock`);
}

export function createStaticIPCHandle(
    directoryPath: string,
    type: string,
    version: string,
    { runtimeDir, portable } = { runtimeDir: XDG_RUNTIME_DIR, portable: !!process.env['VSCODE_PORTABLE'] }
): string {
    const versionForSocket = version.substr(0, 4);
    const typeForSocket = type.substr(0, 6);
    const userDataHandle = join(directoryPath, `${versionForSocket}-${typeForSocket}.sock`);
    const linuxLimit = safeIpcPathLengths[Platform.Linux];

    if (process.platform === 'linux' && portable && runtimeDir && VSBuffer.byteLength(userDataHandle) > linuxLimit) {
        // Encode 128 bits in 22 filename characters so that a longer scope doesn't cost us socket path space.
        const identity = JSON.stringify([directoryPath, versionForSocket, typeForSocket]);
        const scope = createHash('sha256').update(identity).digest().subarray(0, 16).toString('base64url');
        const handle = join(runtimeDir, `vs-${scope}.sock`);
        if (VSBuffer.byteLength(handle) > linuxLimit) {
            throw new Error(
                localize(
                    'portableIPCHandleTooLong',
                    "Both the portable socket path '{0}' and the XDG_RUNTIME_DIR fallback '{1}' exceed the Linux limit of {2} bytes.",
                    userDataHandle,
                    handle,
                    linuxLimit
                )
            );
        }
        return handle;
    }

    const scopeForSocket = createHash('sha256').update(directoryPath).digest('hex').slice(0, 8);
    if (process.platform === 'win32') {
        return `\\\\.\\pipe\\${scopeForSocket}-${version}-${type}-sock`;
    }

    const result =
        process.platform !== 'darwin' && runtimeDir && !portable
            ? join(runtimeDir, `vscode-${scopeForSocket}-${versionForSocket}-${typeForSocket}.sock`)
            : userDataHandle;
    validateIPCHandleLength(result);

    return result;
}

function validateIPCHandleLength(handle: string): void {
    const limit = safeIpcPathLengths[platform];
    if (typeof limit === 'number' && handle.length > limit) {
        // https://nodejs.org/api/net.html#net_identifying_paths_for_ipc_connections
        console.warn(`WARNING: IPC handle "${handle}" is longer than ${limit} chars, try a shorter --user-data-dir`);
    }
}

export class Server extends IPCServer {
    private static toClientConnectionEvent(server: NetServer): Event<ClientConnectionEvent> {
        const onConnection = Event.fromNodeEventEmitter<Socket>(server, 'connection');

        return Event.map(onConnection, (socket) => ({
            protocol: new Protocol(new NodeSocket(socket, 'ipc-server-connection')),
            onDidClientDisconnect: Event.once(Event.fromNodeEventEmitter<void>(socket, 'close'))
        }));
    }

    private server: NetServer | null;

    constructor(server: NetServer) {
        super(Server.toClientConnectionEvent(server));
        this.server = server;
    }

    override dispose(): void {
        super.dispose();
        if (this.server) {
            this.server.close();
            this.server = null;
        }
    }
}

export function serve(port: number): Promise<Server>;
export function serve(namedPipe: string): Promise<Server>;
export function serve(hook: number | string): Promise<Server> {
    return new Promise<Server>((resolve, reject) => {
        const server = createServer();

        server.on('error', reject);
        server.listen(hook, () => {
            server.removeListener('error', reject);
            resolve(new Server(server));
        });
    });
}

export function connect(options: { host: string; port: number }, clientId: string): Promise<Client>;
export function connect(namedPipe: string, clientId: string): Promise<Client>;
export function connect(hook: { host: string; port: number } | string, clientId: string): Promise<Client> {
    return new Promise<Client>((resolve, reject) => {
        let socket: Socket;

        const callbackHandler = () => {
            socket.removeListener('error', reject);
            resolve(Client.fromSocket(new NodeSocket(socket, `ipc-client${clientId}`), clientId));
        };

        if (typeof hook === 'string') {
            socket = createConnection(hook, callbackHandler);
        } else {
            socket = createConnection(hook, callbackHandler);
        }

        socket.once('error', reject);
    });
}
