/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Connection, createConnection, Disposable } from 'vscode-languageserver/node';

import { RuntimeEnvironment, startServer } from '../htmlServer.js';
import { formatError } from '../utils/runner.js';
import { getNodeFileFS } from './nodeFs.js';

// Create a connection for the server.
const connection: Connection = createConnection();

console.log = connection.console.log.bind(connection.console);
console.error = connection.console.error.bind(connection.console);

process.on('unhandledRejection', (e: unknown) => {
    connection.console.error(formatError(`Unhandled exception`, e));
});

const runtime: RuntimeEnvironment = {
    timer: {
        setImmediate(callback: () => void): Disposable {
            const handle = setImmediate(callback);
            return { dispose: () => clearImmediate(handle) };
        },
        setTimeout(callback: () => void, ms: number): Disposable {
            const handle = setTimeout(callback, ms);
            return { dispose: () => clearTimeout(handle) };
        }
    },
    fileFs: getNodeFileFS()
};

startServer(connection, runtime);
