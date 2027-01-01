/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { VSBuffer } from '@vswork/core/common/buffer.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable, DisposableMap, DisposableStore } from '@vswork/core/common/lifecycle.js';
import { ISocket, SocketCloseEventType } from '@vswork/core/parts/ipc/common/ipc.net.js';
import { connectManagedSocket, ManagedSocket, RemoteSocketHalf } from '@vswork/platform/remote/common/managedSocket.js';
import {
    ManagedRemoteConnection,
    RemoteConnectionType
} from '@vswork/platform/remote/common/remoteAuthorityResolver.js';
import {
    IRemoteSocketFactoryService,
    ISocketFactory
} from '@vswork/platform/remote/common/remoteSocketFactoryService.js';

import { extHostNamedCustomer, IExtHostContext } from '@/vs/workbench/services/extensions/common/extHostCustomers.js';
import {
    ExtHostContext,
    ExtHostManagedSocketsShape,
    MainContext,
    MainThreadManagedSocketsShape
} from '@/vs/workbench/api/common/extHost.protocol.js';

@extHostNamedCustomer(MainContext.MainThreadManagedSockets)
export class MainThreadManagedSockets extends Disposable implements MainThreadManagedSocketsShape {
    private readonly _proxy: ExtHostManagedSocketsShape;
    private readonly _registrations = this._register(new DisposableMap<number>());
    private readonly _remoteSockets = new Map<number, RemoteSocketHalf>();

    constructor(
        extHostContext: IExtHostContext,
        @IRemoteSocketFactoryService
        private readonly _remoteSocketFactoryService: IRemoteSocketFactoryService
    ) {
        super();
        this._proxy = extHostContext.getProxy(ExtHostContext.ExtHostManagedSockets);
    }

    $registerSocketFactory(socketFactoryId: number): Promise<void> {
        return asPromise(() => {
            const { _proxy, _remoteSockets } = this;
            const store = new DisposableStore();
            const socketFactory = new (class implements ISocketFactory<RemoteConnectionType.Managed> {
                supports(connectTo: ManagedRemoteConnection): boolean {
                    return connectTo.id === socketFactoryId;
                }

                connect(
                    connectTo: ManagedRemoteConnection,
                    path: string,
                    query: string,
                    debugLabel: string
                ): Promise<ISocket> {
                    return new Promise<ISocket>((resolve, reject) => {
                        if (connectTo.id !== socketFactoryId) {
                            reject(new Error('Invalid connectTo'));
                            return;
                        }

                        const factoryId = connectTo.id;
                        _proxy
                            .$openRemoteSocket(factoryId)
                            .then((socketId) => {
                                const half: RemoteSocketHalf = {
                                    onClose: new Emitter(),
                                    onData: new Emitter(),
                                    onEnd: new Emitter()
                                };
                                _remoteSockets.set(socketId, half);

                                MainThreadManagedSocket.connect(socketId, _proxy, path, query, debugLabel, half).then(
                                    (socket) => {
                                        store.add(
                                            Event.once(socket.onDidDispose)(() => _remoteSockets.delete(socketId))
                                        );
                                        resolve(socket);
                                    },
                                    (err: unknown) => {
                                        _remoteSockets.delete(socketId);
                                        reject(err instanceof Error ? err : new Error(String(err)));
                                    }
                                );
                            })
                            .catch(reject);
                    });
                }
            })();
            store.add(this._remoteSocketFactoryService.register(RemoteConnectionType.Managed, socketFactory));
            this._registrations.set(socketFactoryId, store);
        });
    }

    $unregisterSocketFactory(socketFactoryId: number): Promise<void> {
        return asPromise(() => {
            this._registrations.deleteAndDispose(socketFactoryId);
        });
    }

    $onDidManagedSocketHaveData(socketId: number, data: VSBuffer): void {
        this._remoteSockets.get(socketId)?.onData.fire(data);
    }

    $onDidManagedSocketClose(socketId: number, error: string | undefined): void {
        this._remoteSockets
            .get(socketId)
            ?.onClose.fire({
                type: SocketCloseEventType.NodeSocketCloseEvent,
                error: error ? new Error(error) : undefined,
                hadError: !!error
            });
        this._remoteSockets.delete(socketId);
    }

    $onDidManagedSocketEnd(socketId: number): void {
        this._remoteSockets.get(socketId)?.onEnd.fire();
    }
}

export class MainThreadManagedSocket extends ManagedSocket {
    public static connect(
        socketId: number,
        proxy: ExtHostManagedSocketsShape,
        path: string,
        query: string,
        debugLabel: string,
        half: RemoteSocketHalf
    ): Promise<MainThreadManagedSocket> {
        const socket = new MainThreadManagedSocket(socketId, proxy, debugLabel, half);
        return connectManagedSocket(socket, path, query, half);
    }

    private constructor(
        private readonly socketId: number,
        private readonly proxy: ExtHostManagedSocketsShape,
        debugLabel: string,
        half: RemoteSocketHalf
    ) {
        super(debugLabel, half);
    }

    public override write(buffer: VSBuffer): void {
        this.proxy.$remoteSocketWrite(this.socketId, buffer);
    }

    protected override closeRemote(): void {
        this.proxy.$remoteSocketEnd(this.socketId);
    }

    public override drain(): Promise<void> {
        return this.proxy.$remoteSocketDrain(this.socketId);
    }
}
