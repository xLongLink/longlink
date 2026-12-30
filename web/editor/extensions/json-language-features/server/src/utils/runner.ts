/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken, LSPErrorCodes, ResponseError } from 'vscode-languageserver';

import { RuntimeEnvironment } from '../jsonServer.js';

export function formatError(message: string, err: unknown): string {
    if (err instanceof Error) {
        const error = err;
        return `${message}: ${error.message}\n${error.stack}`;
    }
    const detail = String(err);
    return typeof err === 'string' || err ? `${message}: ${detail}` : message;
}

export function runSafeAsync<T>(
    runtime: RuntimeEnvironment,
    func: () => T | Thenable<T>,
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

export function runSafe<T, E>(
    runtime: RuntimeEnvironment,
    func: () => T,
    errorVal: T,
    errorMessage: string,
    token: CancellationToken
): Thenable<T | ResponseError<E>> {
    return new Promise<T | ResponseError<E>>((resolve) => {
        runtime.timer.setImmediate(() => {
            if (token.isCancellationRequested) {
                resolve(cancelValue());
            } else {
                try {
                    const result = func();
                    if (token.isCancellationRequested) {
                        resolve(cancelValue());
                    } else {
                        resolve(result);
                    }
                } catch (e) {
                    console.error(formatError(errorMessage, e));
                    resolve(errorVal);
                }
            }
        });
    });
}

function cancelValue() {
    return new ResponseError<never>(LSPErrorCodes.RequestCancelled, 'Request cancelled');
}
