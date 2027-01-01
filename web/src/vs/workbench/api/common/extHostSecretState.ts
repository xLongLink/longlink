/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { Emitter } from '@vswork/core/common/event.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';

import { ExtHostSecretStateShape, MainContext, MainThreadSecretStateShape } from '@/vs/workbench/api/common/extHost.protocol.js';
import { IExtHostRpcService } from '@/vs/workbench/api/common/extHostRpcService.js';

export class ExtHostSecretState implements ExtHostSecretStateShape {
    private _proxy: MainThreadSecretStateShape;
    private _onDidChangePassword = new Emitter<{ extensionId: string; key: string }>();
    readonly onDidChangePassword = this._onDidChangePassword.event;

    constructor(mainContext: IExtHostRpcService) {
        this._proxy = mainContext.getProxy(MainContext.MainThreadSecretState);
    }

    $onDidChangePassword(e: { extensionId: string; key: string }): Promise<void> {
        return asPromise(() => {
            this._onDidChangePassword.fire(e);
        });
    }

    get(extensionId: string, key: string): Promise<string | undefined> {
        return this._proxy.$getPassword(extensionId, key);
    }

    store(extensionId: string, key: string, value: string): Promise<void> {
        return this._proxy.$setPassword(extensionId, key, value);
    }

    delete(extensionId: string, key: string): Promise<void> {
        return this._proxy.$deletePassword(extensionId, key);
    }

    keys(extensionId: string): Promise<string[]> {
        return this._proxy.$getKeys(extensionId);
    }
}

export type IExtHostSecretState = ExtHostSecretState;
export const IExtHostSecretState = createDecorator<IExtHostSecretState>('IExtHostSecretState');
