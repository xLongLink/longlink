/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { promises as fs } from 'fs';

import * as l10n from '@vscode/l10n';
import requestLight, { XHRResponse } from 'request-light';
import { Connection, createConnection, Disposable } from 'vscode-languageserver/node';
import { URI as Uri } from 'vscode-uri';

import { RequestService, RuntimeEnvironment, startServer } from '../jsonServer.js';
import { formatError } from '../utils/runner.js';

const { xhr, configure: configureHttpRequests, getErrorStatusDescription } = requestLight;

// Create a connection for the server.
const connection: Connection = createConnection();

console.log = connection.console.log.bind(connection.console);
console.error = connection.console.error.bind(connection.console);

process.on('unhandledRejection', (e: unknown) => {
    connection.console.error(formatError(`Unhandled exception`, e));
});

function getHTTPRequestService(): RequestService {
    return {
        getContent(uri: string, _encoding?: string) {
            const headers = { 'Accept-Encoding': 'gzip, deflate' };
            return xhr({ url: uri, followRedirects: 5, headers }).then(
                (response) => {
                    return response.responseText;
                },
                (error: XHRResponse) => {
                    throw new Error(
                        error.responseText ||
                            getErrorStatusDescription(error.status) ||
                            (error instanceof Error ? error.toString() : Object.prototype.toString.call(error)),
                        { cause: error }
                    );
                }
            );
        }
    };
}

function getFileRequestService(): RequestService {
    return {
        async getContent(location: string, encoding?: BufferEncoding) {
            try {
                const uri = Uri.parse(location);
                return await fs.readFile(uri.fsPath, encoding ?? 'utf8');
            } catch (e: unknown) {
                if (!(e instanceof Error && 'code' in e)) {
                    throw e;
                }
                if (e.code === 'ENOENT') {
                    throw new Error(l10n.t('Schema not found: {0}', location), { cause: e });
                } else if (e.code === 'EISDIR') {
                    throw new Error(l10n.t('{0} is a directory, not a file', location), { cause: e });
                }
                throw e;
            }
        }
    };
}

const runtime: RuntimeEnvironment = {
    timer: {
        setImmediate<Args extends unknown[]>(callback: (...args: Args) => void, ...args: Args): Disposable {
            const handle = setImmediate(callback, ...args);
            return { dispose: () => clearImmediate(handle) };
        },
        setTimeout<Args extends unknown[]>(callback: (...args: Args) => void, ms: number, ...args: Args): Disposable {
            const handle = setTimeout(callback, ms, ...args);
            return { dispose: () => clearTimeout(handle) };
        }
    },
    file: getFileRequestService(),
    http: getHTTPRequestService(),
    configureHttpRequests
};

startServer(connection, runtime);
