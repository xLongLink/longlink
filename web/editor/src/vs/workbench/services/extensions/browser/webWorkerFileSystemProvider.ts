/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { NotSupportedError } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import { Disposable, IDisposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import {
    createFileSystemProviderError,
    FileSystemProviderCapabilities,
    FileSystemProviderErrorCode,
    FileType,
    IFileDeleteOptions,
    IFileOverwriteOptions,
    IFileSystemProviderWithFileReadWriteCapability,
    IFileWriteOptions,
    IStat
} from '@vswork/platform/files/common/files.js';

export class FetchFileSystemProvider implements IFileSystemProviderWithFileReadWriteCapability {
    readonly capabilities =
        FileSystemProviderCapabilities.Readonly +
        FileSystemProviderCapabilities.FileReadWrite +
        FileSystemProviderCapabilities.PathCaseSensitive;
    readonly onDidChangeCapabilities = Event.None;
    readonly onDidChangeFile = Event.None;

    // working implementations
    async readFile(resource: URI): Promise<Uint8Array> {
        try {
            const res = await fetch(resource.toString(true));
            if (res.status === 200) {
                return new Uint8Array(await res.arrayBuffer());
            }
            throw createFileSystemProviderError(res.statusText, FileSystemProviderErrorCode.Unknown);
        } catch (err) {
            throw createFileSystemProviderError(err as Error, FileSystemProviderErrorCode.Unknown);
        }
    }

    // fake implementations
    stat(_resource: URI): Promise<IStat> {
        return Promise.resolve({ type: FileType.File, size: 0, mtime: 0, ctime: 0 });
    }

    watch(): IDisposable {
        return Disposable.None;
    }

    // error implementations
    writeFile(_resource: URI, _content: Uint8Array, _opts: IFileWriteOptions): Promise<void> {
        throw new NotSupportedError();
    }
    readdir(_resource: URI): Promise<[string, FileType][]> {
        throw new NotSupportedError();
    }
    mkdir(_resource: URI): Promise<void> {
        throw new NotSupportedError();
    }
    delete(_resource: URI, _opts: IFileDeleteOptions): Promise<void> {
        throw new NotSupportedError();
    }
    rename(_from: URI, _to: URI, _opts: IFileOverwriteOptions): Promise<void> {
        throw new NotSupportedError();
    }
}
