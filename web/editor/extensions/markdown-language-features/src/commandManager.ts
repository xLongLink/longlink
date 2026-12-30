/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';

export interface Command {
    readonly id: string;

    execute(...args: unknown[]): unknown;
}

export class CommandManager {
    readonly #commands = new Map<string, vscode.Disposable>();

    public dispose() {
        for (const registration of this.#commands.values()) {
            registration.dispose();
        }
        this.#commands.clear();
    }

    public register<T extends Command>(command: T): vscode.Disposable {
        this.#registerCommand(command.id, command.execute.bind(command));
        return new vscode.Disposable(() => {
            this.#commands.delete(command.id);
        });
    }

    #registerCommand(id: string, impl: (...args: unknown[]) => unknown) {
        if (this.#commands.has(id)) {
            return;
        }

        this.#commands.set(id, vscode.commands.registerCommand(id, impl));
    }
}
