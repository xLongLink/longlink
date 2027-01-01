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
    FilePermission,
    FileSystemProviderCapabilities,
    FileSystemProviderErrorCode,
    FileType,
    IFileDeleteOptions,
    IFileOverwriteOptions,
    IFileSystemProviderWithFileReadWriteCapability,
    IStat,
    IWatchOptions
} from '@vswork/platform/files/common/files.js';

import {
    ChangeType,
    decodeEditSessionFileContent,
    EDIT_SESSIONS_SCHEME,
    EditSession,
    IEditSessionsStorageService
} from '@/vs/workbench/contrib/editSessions/common/editSessions.js';

export class EditSessionsFileSystemProvider implements IFileSystemProviderWithFileReadWriteCapability {
    static readonly SCHEMA = EDIT_SESSIONS_SCHEME;

    constructor(
        @IEditSessionsStorageService
        private editSessionsStorageService: IEditSessionsStorageService
    ) {}

    readonly capabilities: FileSystemProviderCapabilities =
        FileSystemProviderCapabilities.Readonly + FileSystemProviderCapabilities.FileReadWrite;

    async readFile(resource: URI): Promise<Uint8Array> {
        const match = /(?<ref>[^/]+)\/(?<folderName>[^/]+)\/(?<filePath>.*)/.exec(resource.path.substring(1));
        if (!match?.groups) {
            throw createFileSystemProviderError(resource.toString(), FileSystemProviderErrorCode.FileNotFound);
        }
        const { ref, folderName, filePath } = match.groups;
        const data = await this.editSessionsStorageService.read('editSessions', ref);
        if (!data) {
            throw createFileSystemProviderError(resource.toString(), FileSystemProviderErrorCode.FileNotFound);
        }
        const content = JSON.parse(data.content) as EditSession;
        const change = content.folders
            .find((f) => f.name === folderName)
            ?.workingChanges.find((change) => change.relativeFilePath === filePath);
        if (!change || change.type === ChangeType.Deletion) {
            throw createFileSystemProviderError(resource.toString(), FileSystemProviderErrorCode.FileNotFound);
        }
        return decodeEditSessionFileContent(content.version, change.contents).buffer;
    }

    async stat(resource: URI): Promise<IStat> {
        const content = await this.readFile(resource);
        const currentTime = Date.now();
        return {
            type: FileType.File,
            permissions: FilePermission.Readonly,
            mtime: currentTime,
            ctime: currentTime,
            size: content.byteLength
        };
    }

    //#region Unsupported file operations
    readonly onDidChangeCapabilities = Event.None;
    readonly onDidChangeFile = Event.None;

    watch(_resource: URI, _opts: IWatchOptions): IDisposable {
        return Disposable.None;
    }

    async mkdir(_resource: URI): Promise<void> {}
    readdir(_resource: URI): Promise<[string, FileType][]> {
        return Promise.resolve([]);
    }

    async rename(_from: URI, _to: URI, _opts: IFileOverwriteOptions): Promise<void> {}
    async delete(_resource: URI, _opts: IFileDeleteOptions): Promise<void> {}

    writeFile() {
        return Promise.reject(new NotSupportedError());
    }
    //#endregion
}
