/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable, IDisposable } from '@vswork/core/common/lifecycle.js';
import { ReadableStreamEvents } from '@vswork/core/common/stream.js';
import { URI } from '@vswork/core/common/uri.js';

import {
    FileSystemProviderCapabilities,
    FileType,
    IFileChange,
    IFileDeleteOptions,
    IFileOpenOptions,
    IFileOverwriteOptions,
    IFileReadStreamOptions,
    IFileSystemProvider,
    IFileWriteOptions,
    IStat,
    IWatchOptions
} from '../../../../../src/vs/platform/files/common/files.js';

export class NullFileSystemProvider implements IFileSystemProvider {
    capabilities: FileSystemProviderCapabilities = FileSystemProviderCapabilities.Readonly;

    private readonly _onDidChangeCapabilities = new Emitter<void>();
    readonly onDidChangeCapabilities: Event<void> = this._onDidChangeCapabilities.event;

    private readonly _onDidChangeFile = new Emitter<readonly IFileChange[]>();
    readonly onDidChangeFile: Event<readonly IFileChange[]> = this._onDidChangeFile.event;

    constructor(private disposableFactory: () => IDisposable = () => Disposable.None) {}

    emitFileChangeEvents(changes: IFileChange[]): void {
        this._onDidChangeFile.fire(changes);
    }

    setCapabilities(capabilities: FileSystemProviderCapabilities): void {
        this.capabilities = capabilities;

        this._onDidChangeCapabilities.fire();
    }

    watch(_resource: URI, _opts: IWatchOptions): IDisposable {
        return this.disposableFactory();
    }
    stat(_resource: URI): Promise<IStat> {
        return asPromise(() => {
            return undefined!;
        });
    }
    mkdir(_resource: URI): Promise<void> {
        return Promise.resolve(undefined);
    }
    readdir(_resource: URI): Promise<[string, FileType][]> {
        return asPromise(() => {
            return undefined!;
        });
    }
    delete(_resource: URI, _opts: IFileDeleteOptions): Promise<void> {
        return Promise.resolve(undefined);
    }
    rename(_from: URI, _to: URI, _opts: IFileOverwriteOptions): Promise<void> {
        return Promise.resolve(undefined);
    }
    copy(_from: URI, _to: URI, _opts: IFileOverwriteOptions): Promise<void> {
        return Promise.resolve(undefined);
    }
    readFile(_resource: URI): Promise<Uint8Array> {
        return asPromise(() => {
            return undefined!;
        });
    }
    readFileStream(
        _resource: URI,
        _opts: IFileReadStreamOptions,
        _token: CancellationToken
    ): ReadableStreamEvents<Uint8Array> {
        return undefined!;
    }
    writeFile(_resource: URI, _content: Uint8Array, _opts: IFileWriteOptions): Promise<void> {
        return Promise.resolve(undefined);
    }
    open(_resource: URI, _opts: IFileOpenOptions): Promise<number> {
        return asPromise(() => {
            return undefined!;
        });
    }
    close(_fd: number): Promise<void> {
        return Promise.resolve(undefined);
    }
    read(_fd: number, _pos: number, _data: Uint8Array, _offset: number, _length: number): Promise<number> {
        return asPromise(() => {
            return undefined!;
        });
    }
    write(_fd: number, _pos: number, _data: Uint8Array, _offset: number, _length: number): Promise<number> {
        return asPromise(() => {
            return undefined!;
        });
    }
}
