/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Connection, createConnection, Disposable } from 'vscode-languageserver/node';

import { RuntimeEnvironment, startServer } from '../cssServer.js';
import { formatError } from '../utils/runner.js';
import { getNodeFSRequestService } from './nodeFs.js';

// Create a connection for the server.
const connection: Connection = createConnection();

console.log = connection.console.log.bind(connection.console);
console.error = connection.console.error.bind(connection.console);

process.on('unhandledRejection', (e: unknown) => {
    connection.console.error(formatError(`Unhandled exception`, e));
});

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
    file: getNodeFSRequestService()
};

startServer(connection, runtime);
