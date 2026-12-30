/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { LanguageClient, LanguageClientOptions } from 'vscode-languageclient/browser';

import { MdLanguageClient, startClient } from './client/client';
import { activateMarkdown } from './extension.shared';
export { deactivate } from './extension.shared';
import { IMdParser } from './markdownEngine';

export async function activate(context: vscode.ExtensionContext) {
    return activateMarkdown(context, startServer);
}

function startServer(context: vscode.ExtensionContext, parser: IMdParser): Promise<MdLanguageClient> {
    const serverMain = vscode.Uri.joinPath(context.extensionUri, 'dist', 'browser', 'serverWorkerMain.js');

    const worker = new Worker(serverMain.toString());
    worker.postMessage({ i10lLocation: vscode.l10n.uri?.toString() ?? '' });

    return startClient((id: string, name: string, clientOptions: LanguageClientOptions) => {
        return new LanguageClient(id, name, worker, clientOptions);
    }, parser);
}
