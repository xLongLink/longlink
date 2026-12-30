/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, ExtensionContext, l10n, Uri } from 'vscode';
import { LanguageClientOptions } from 'vscode-languageclient';
import { LanguageClient } from 'vscode-languageclient/browser';

import { AsyncDisposable, LanguageClientConstructor, startClient } from '../htmlClient';

let client: AsyncDisposable | undefined;

// this method is called when vs code is activated
export async function activate(context: ExtensionContext) {
    const serverMain = Uri.joinPath(context.extensionUri, 'server/dist/browser/htmlServerMain.js');
    try {
        const worker = new Worker(serverMain.toString());
        worker.postMessage({ i10lLocation: l10n.uri?.toString(false) ?? '' });

        const newLanguageClient: LanguageClientConstructor = (
            id: string,
            name: string,
            clientOptions: LanguageClientOptions
        ) => {
            return new LanguageClient(id, name, worker, clientOptions);
        };

        const timer = {
            setTimeout(callback: () => void, ms: number): Disposable {
                const handle = setTimeout(callback, ms);
                return { dispose: () => clearTimeout(handle) };
            }
        };

        client = await startClient(newLanguageClient, { timer });
    } catch (e) {
        console.log(e);
    }
}

export async function deactivate(): Promise<void> {
    if (client) {
        await client.dispose();
        client = undefined;
    }
}
