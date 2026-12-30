/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';

import TelemetryReporter from '@vscode/extension-telemetry';
import { Disposable, ExtensionContext, l10n } from 'vscode';
import { LanguageClient, LanguageClientOptions, ServerOptions, TransportKind } from 'vscode-languageclient/node';

import { AsyncDisposable, LanguageClientConstructor, startClient } from '../htmlClient';
import { getNodeFileFS } from './nodeFs';

let telemetry: TelemetryReporter | undefined;
let client: AsyncDisposable | undefined;

// this method is called when vs code is activated
export async function activate(context: ExtensionContext) {
    const clientPackageJSON = await getPackageInfo(context);
    telemetry = new TelemetryReporter(clientPackageJSON.aiKey);

    const serverMain = `./server/${clientPackageJSON.main.indexOf('/dist/') !== -1 ? 'dist' : 'out'}/node/htmlServerMain`;
    const serverModule = context.asAbsolutePath(serverMain);

    // The debug options for the server
    const debugOptions = { execArgv: ['--nolazy', '--inspect=' + (8000 + Math.round(Math.random() * 999))] };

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

    const timer = {
        setTimeout(callback: () => void, ms: number): Disposable {
            const handle = setTimeout(callback, ms);
            return { dispose: () => clearTimeout(handle) };
        }
    };

    // pass the location of the localization bundle to the server
    process.env['VSCODE_L10N_BUNDLE_LOCATION'] = l10n.uri?.toString() ?? '';

    client = await startClient(newLanguageClient, { fileFs: getNodeFileFS(), telemetry, timer });
}

export async function deactivate(): Promise<void> {
    if (client) {
        await client.dispose();
        client = undefined;
    }
}

interface IPackageInfo {
    aiKey: string;
    main: string;
}

async function getPackageInfo(context: ExtensionContext): Promise<IPackageInfo> {
    const location = context.asAbsolutePath('./package.json');
    try {
        const info: unknown = JSON.parse(await fs.promises.readFile(location, 'utf8'));
        if (
            info &&
            typeof info === 'object' &&
            'aiKey' in info &&
            typeof info.aiKey === 'string' &&
            'main' in info &&
            typeof info.main === 'string'
        ) {
            return { aiKey: info.aiKey, main: info.main };
        }
        throw new Error('Invalid HTML extension manifest');
    } catch (e) {
        console.log(`Problems reading ${location}: ${e}`);
        return { aiKey: '', main: '' };
    }
}
