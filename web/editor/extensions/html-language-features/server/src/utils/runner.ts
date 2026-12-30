/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken, LSPErrorCodes, ResponseError } from 'vscode-languageserver';

import { RuntimeEnvironment } from '../htmlServer.js';

export function formatError(message: string, err: unknown): string {
    if (err instanceof Error) {
        const error = err;
        return `${message}: ${error.message}\n${error.stack}`;
    } else if (typeof err === 'string') {
        return `${message}: ${err}`;
    } else if (err) {
        const description = (err.toString ?? Object.prototype.toString).call(err);
        return `${message}: ${description}`;
    }
    return message;
}

export function runSafe<T>(
    runtime: RuntimeEnvironment,
    func: () => Thenable<T>,
    errorVal: T,
    errorMessage: string,
    token: CancellationToken
): Thenable<T | ResponseError<never>> {
    return new Promise<T | ResponseError<never>>((resolve, reject) => {
        runtime.timer.setImmediate(() => {
            if (token.isCancellationRequested) {
                resolve(cancelValue());
                return;
            }
            Promise.resolve()
                .then(func)
                .then(
                    (result) => {
                        if (token.isCancellationRequested) {
                            resolve(cancelValue());
                        } else {
                            resolve(result);
                        }
                    },
                    (e) => {
                        console.error(formatError(errorMessage, e));
                        resolve(errorVal);
                    }
                )
                .catch(reject);
        });
    });
}

function cancelValue<E>() {
    return new ResponseError<E>(LSPErrorCodes.RequestCancelled, 'Request cancelled');
}
