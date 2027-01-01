/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DeferredPromise, RunOnceScheduler } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';
import { IExtensionDescription } from '@vswork/platform/extensions/common/extensions.js';
import type * as vscode from 'vscode';

import { ExtHostStorage } from '@/vs/workbench/api/common/extHostStorage.js';

export class ExtensionMemento implements vscode.Memento {
    protected readonly _id: string;
    private readonly _shared: boolean;
    protected readonly _storage: ExtHostStorage;

    private readonly _init: Promise<ExtensionMemento>;
    private _value?: { [n: string]: unknown };
    private readonly _storageListener: IDisposable;

    private _deferredPromises: Map<string, DeferredPromise<void>> = new Map();
    private _scheduler: RunOnceScheduler;

    constructor(id: string, global: boolean, storage: ExtHostStorage) {
        this._id = id;
        this._shared = global;
        this._storage = storage;

        this._init = this._storage
            .initializeExtensionStorage(this._shared, this._id, Object.create(null) as Record<string, unknown>)
            .then((value) => {
                this._value = value as Record<string, unknown> | undefined;
                return this;
            });

        this._storageListener = this._storage.onDidChangeStorage((e) => {
            if (e.shared === this._shared && e.key === this._id) {
                this._value = e.value as Record<string, unknown>;
            }
        });

        this._scheduler = new RunOnceScheduler(() => {
            const records = this._deferredPromises;
            this._deferredPromises = new Map();
            (async () => {
                try {
                    await this._storage.setValue(this._shared, this._id, this._value!);
                    for (const value of records.values()) {
                        void value.complete();
                    }
                } catch (e) {
                    for (const value of records.values()) {
                        void value.error(e instanceof Error ? e : String(e));
                    }
                }
            })().catch(onUnexpectedError);
        }, 0);
    }

    keys(): readonly string[] {
        // Filter out `undefined` values, as they can stick around in the `_value` until the `onDidChangeStorage` event runs
        return Object.entries(this._value ?? {})
            .filter(([, value]) => value !== undefined)
            .map(([key]) => key);
    }

    get whenReady(): Promise<ExtensionMemento> {
        return this._init;
    }

    get<T>(key: string): T | undefined;
    get<T>(key: string, defaultValue: T): T;
    get<T>(key: string, defaultValue?: T): T {
        let value = this._value![key];
        if (typeof value === 'undefined') {
            value = defaultValue;
        }
        return value as T;
    }

    update(key: string, value: unknown): Promise<void> {
        if (value !== null && typeof value === 'object') {
            // Prevent the value from being as-is for until we have
            // received the change event from the main side by emulating
            // the treatment of values via JSON parsing and stringifying.
            // (https://github.com/microsoft/vscode/issues/209479)
            this._value![key] = JSON.parse(JSON.stringify(value));
        } else {
            this._value![key] = value;
        }

        const record = this._deferredPromises.get(key);
        if (record !== undefined) {
            return record.p;
        }

        const promise = new DeferredPromise<void>();
        this._deferredPromises.set(key, promise);

        if (!this._scheduler.isScheduled()) {
            this._scheduler.schedule();
        }

        return promise.p;
    }

    dispose(): void {
        this._storageListener.dispose();
    }
}

export class ExtensionGlobalMemento extends ExtensionMemento {
    private readonly _extension: IExtensionDescription;

    setKeysForSync(keys: string[]): void {
        this._storage.registerExtensionStorageKeysToSync({ id: this._id, version: this._extension.version }, keys);
    }

    constructor(extensionDescription: IExtensionDescription, storage: ExtHostStorage) {
        super(extensionDescription.identifier.value, true, storage);
        this._extension = extensionDescription;
    }
}
