/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    BrowserMessageReader,
    BrowserMessageWriter,
    createConnection,
    Disposable
} from 'vscode-languageserver/browser';

import { RuntimeEnvironment, startServer } from '../htmlServer.js';

const messageReader = new BrowserMessageReader(self);
const messageWriter = new BrowserMessageWriter(self);

const connection = createConnection(messageReader, messageWriter);

console.log = connection.console.log.bind(connection.console);
console.error = connection.console.error.bind(connection.console);

const runtime: RuntimeEnvironment = {
    timer: {
        setImmediate(callback: () => void): Disposable {
            const handle = setTimeout(callback, 0);
            return { dispose: () => clearTimeout(handle) };
        },
        setTimeout(callback: () => void, ms: number): Disposable {
            const handle = setTimeout(callback, ms);
            return { dispose: () => clearTimeout(handle) };
        }
    }
};

startServer(connection, runtime);
