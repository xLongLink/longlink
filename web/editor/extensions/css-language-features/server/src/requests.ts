/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Connection, RequestType } from 'vscode-languageserver';

import { RuntimeEnvironment } from './cssServer.js';

export const FsContentRequest = new RequestType<{ uri: string; encoding?: string }, string, unknown>('fs/content');
export const FsStatRequest = new RequestType<string, FileStat, unknown>('fs/stat');

export const FsReadDirRequest = new RequestType<string, [string, FileType][], unknown>('fs/readDir');

export enum FileType {
    /**
     * The file type is unknown.
     */
    Unknown = 0,
    /**
     * A regular file.
     */
    File = 1,
    /**
     * A directory.
     */
    Directory = 2,
    /**
     * A symbolic link to a file.
     */
    SymbolicLink = 64
}
export interface FileStat {
    /**
     * The type of the file, e.g. is a regular file, a directory, or symbolic link
     * to a file.
     */
    type: FileType;
    /**
     * The creation timestamp in milliseconds elapsed since January 1, 1970 00:00:00 UTC.
     */
    ctime: number;
    /**
     * The modification timestamp in milliseconds elapsed since January 1, 1970 00:00:00 UTC.
     */
    mtime: number;
    /**
     * The size in bytes.
     */
    size: number;
}

export interface RequestService {
    getContent(uri: string, encoding?: string): Promise<string>;

    stat(uri: string): Promise<FileStat>;
    readDirectory(uri: string): Promise<[string, FileType][]>;
}

export function getRequestService(
    handledSchemas: string[],
    connection: Connection,
    runtime: RuntimeEnvironment
): RequestService {
    const builtInHandlers: { [protocol: string]: RequestService | undefined } = {};
    for (const protocol of handledSchemas) {
        if (protocol === 'file') {
            builtInHandlers[protocol] = runtime.file;
        } else if (protocol === 'http' || protocol === 'https') {
            builtInHandlers[protocol] = runtime.http;
        }
    }
    return {
        async stat(uri: string): Promise<FileStat> {
            const handler = builtInHandlers[getScheme(uri)];
            if (handler) {
                return handler.stat(uri);
            }
            const res = await connection.sendRequest(FsStatRequest, uri.toString());
            return res;
        },
        readDirectory(uri: string): Promise<[string, FileType][]> {
            const handler = builtInHandlers[getScheme(uri)];
            if (handler) {
                return handler.readDirectory(uri);
            }
            return connection.sendRequest(FsReadDirRequest, uri.toString());
        },
        getContent(uri: string, encoding?: string): Promise<string> {
            const handler = builtInHandlers[getScheme(uri)];
            if (handler) {
                return handler.getContent(uri, encoding);
            }
            return connection.sendRequest(FsContentRequest, { uri: uri.toString(), encoding });
        }
    };
}

function getScheme(uri: string) {
    return uri.substr(0, uri.indexOf(':'));
}
