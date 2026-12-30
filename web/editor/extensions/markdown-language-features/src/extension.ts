/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { LanguageClient, ServerOptions, TransportKind } from 'vscode-languageclient/node';

import { MdLanguageClient, startClient } from './client/client';
import { activateMarkdown } from './extension.shared';
export { deactivate } from './extension.shared';
import { IMdParser } from './markdownEngine';
import { getExtensionManifest } from './markdownExtensions';

export async function activate(context: vscode.ExtensionContext) {
    return activateMarkdown(context, startServer);
}

function startServer(context: vscode.ExtensionContext, parser: IMdParser): Promise<MdLanguageClient> {
    const { main } = getExtensionManifest(context.extension);
    if (typeof main !== 'string') {
        throw new TypeError('Missing Markdown extension entry point');
    }
    const isDebugBuild = main.includes('/out/');

    // The unbundled server is resolved like an import: the bun workspace usually installs it in a
    // parent node_modules folder rather than in this extension's.
    const serverModule = isDebugBuild
        ? // For local non bundled version of vscode-markdown-languageserver
          // ? require.resolve('vscode-markdown-languageserver/out/node/workerMain')
          require.resolve('vscode-markdown-languageserver/dist/node/workerMain')
        : context.asAbsolutePath('./dist/serverWorkerMain');

    // The debug options for the server
    const debugOptions = { execArgv: ['--nolazy', '--inspect=' + (7000 + Math.round(Math.random() * 999))] };

    // If the extension is launch in debug mode the debug server options are use
    // Otherwise the run options are used
    const serverOptions: ServerOptions = {
        run: { module: serverModule, transport: TransportKind.ipc },
        debug: { module: serverModule, transport: TransportKind.ipc, options: debugOptions }
    };

    // pass the location of the localization bundle to the server
    process.env['VSCODE_L10N_BUNDLE_LOCATION'] = vscode.l10n.uri?.toString() ?? '';

    return startClient((id, name, clientOptions) => {
        return new LanguageClient(id, name, serverOptions, clientOptions);
    }, parser);
}
