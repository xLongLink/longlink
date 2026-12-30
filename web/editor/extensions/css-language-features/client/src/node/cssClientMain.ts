/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ExtensionContext, extensions, l10n } from 'vscode';
import {
    BaseLanguageClient,
    LanguageClient,
    LanguageClientOptions,
    ServerOptions,
    TransportKind
} from 'vscode-languageclient/node';

import { LanguageClientConstructor, startClient } from '../cssClient';
import { registerDropOrPasteResourceSupport } from '../dropOrPaste/dropOrPasteResource';
import { getNodeFSRequestService } from './nodeFs';

let client: BaseLanguageClient | undefined;

// this method is called when vs code is activated
export async function activate(context: ExtensionContext) {
    const manifest: unknown = extensions.getExtension('vscode.css-language-features')?.packageJSON;
    const clientMain =
        manifest && typeof manifest === 'object' && 'main' in manifest && typeof manifest.main === 'string'
            ? manifest.main
            : '';

    const serverMain = `./server/${clientMain.indexOf('/dist/') !== -1 ? 'dist' : 'out'}/node/cssServerMain`;
    const serverModule = context.asAbsolutePath(serverMain);

    // The debug options for the server
    const debugOptions = { execArgv: ['--nolazy', '--inspect=' + (7000 + Math.round(Math.random() * 999))] };

    // If the extension is launch in debug mode the debug server options are use
    // Otherwise the run options are used
    const serverOptions: ServerOptions = {
        run: { module: serverModule, transport: TransportKind.ipc },
        debug: { module: serverModule, transport: TransportKind.ipc, options: debugOptions }
    };

    const newLanguageClient: LanguageClientConstructor = (
        id: string,
        name: string,
        clientOptions: LanguageClientOptions
    ) => {
        return new LanguageClient(id, name, serverOptions, clientOptions);
    };

    // pass the location of the localization bundle to the server
    process.env['VSCODE_L10N_BUNDLE_LOCATION'] = l10n.uri?.toString() ?? '';

    client = await startClient(context, newLanguageClient, { fs: getNodeFSRequestService(), TextDecoder });

    context.subscriptions.push(registerDropOrPasteResourceSupport({ language: 'css', scheme: '*' }));
}

export async function deactivate(): Promise<void> {
    if (client) {
        await client.stop();
        client = undefined;
    }
}
