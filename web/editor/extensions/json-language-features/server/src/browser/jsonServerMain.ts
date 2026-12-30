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

import { RuntimeEnvironment, startServer } from '../jsonServer.js';

const messageReader = new BrowserMessageReader(self);
const messageWriter = new BrowserMessageWriter(self);

const connection = createConnection(messageReader, messageWriter);

console.log = connection.console.log.bind(connection.console);
console.error = connection.console.error.bind(connection.console);

const runtime: RuntimeEnvironment = {
    timer: {
        setImmediate<Args extends unknown[]>(callback: (...args: Args) => void, ...args: Args): Disposable {
            const handle = setTimeout(callback, 0, ...args);
            return { dispose: () => clearTimeout(handle) };
        },
        setTimeout<Args extends unknown[]>(callback: (...args: Args) => void, ms: number, ...args: Args): Disposable {
            const handle = setTimeout(callback, ms, ...args);
            return { dispose: () => clearTimeout(handle) };
        }
    }
};

startServer(connection, runtime);
