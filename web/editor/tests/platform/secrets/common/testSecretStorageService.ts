/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { Emitter } from '@vswork/core/common/event.js';

import { ISecretStorageService } from '../../../../../src/vs/platform/secrets/common/secrets.js';

export class TestSecretStorageService implements ISecretStorageService {
    declare readonly _serviceBrand: undefined;

    private readonly _storage = new Map<string, string>();
    private readonly _onDidChangeSecretEmitter = new Emitter<string>();
    readonly onDidChangeSecret = this._onDidChangeSecretEmitter.event;

    type = 'in-memory' as const;

    get(key: string): Promise<string | undefined> {
        return asPromise(() => {
            return this._storage.get(key);
        });
    }

    set(key: string, value: string): Promise<void> {
        return asPromise(() => {
            this._storage.set(key, value);
            this._onDidChangeSecretEmitter.fire(key);
        });
    }

    delete(key: string): Promise<void> {
        return asPromise(() => {
            this._storage.delete(key);
            this._onDidChangeSecretEmitter.fire(key);
        });
    }

    keys(): Promise<string[]> {
        return asPromise(() => {
            return Array.from(this._storage.keys());
        });
    }

    // Helper method for tests to clear all secrets
    clear(): void {
        this._storage.clear();
    }

    dispose(): void {
        this._onDidChangeSecretEmitter.dispose();
        this._storage.clear();
    }
}
