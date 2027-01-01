/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { IChannel } from '@vswork/core/parts/ipc/common/ipc.js';

import { IMeteredConnectionService } from '@/vs/platform/meteredConnection/common/meteredConnection.js';

export const METERED_CONNECTION_CHANNEL = 'meteredConnection';

/**
 * Commands supported by the metered connection IPC channel.
 */
export const MeteredConnectionCommand = {
    OnDidChangeIsConnectionMetered: 'OnDidChangeIsConnectionMetered',
    IsConnectionMetered: 'IsConnectionMetered',
    SetIsBrowserConnectionMetered: 'SetIsBrowserConnectionMetered'
} as const;
export type MeteredConnectionCommand = (typeof MeteredConnectionCommand)[keyof typeof MeteredConnectionCommand];

/**
 * IPC channel client for the metered connection service.
 */
export class MeteredConnectionChannelClient extends Disposable implements IMeteredConnectionService {
    declare readonly _serviceBrand: undefined;

    private readonly _onDidChangeIsConnectionMetered = this._register(new Emitter<boolean>());
    public readonly onDidChangeIsConnectionMetered = this._onDidChangeIsConnectionMetered.event;

    private _isConnectionMetered = false;
    public get isConnectionMetered(): boolean {
        return this._isConnectionMetered;
    }

    constructor(channel: IChannel) {
        super();

        channel
            .call<boolean>(MeteredConnectionCommand.IsConnectionMetered)
            .then((value) => {
                this._isConnectionMetered = value;
                if (value) {
                    this._onDidChangeIsConnectionMetered.fire(value);
                }
            })
            .catch(onUnexpectedError);

        this._register(
            channel.listen<boolean>(MeteredConnectionCommand.OnDidChangeIsConnectionMetered)((value) => {
                if (this._isConnectionMetered !== value) {
                    this._isConnectionMetered = value;
                    this._onDidChangeIsConnectionMetered.fire(value);
                }
            })
        );
    }
}
