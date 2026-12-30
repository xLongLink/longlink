/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import * as fs from 'node:fs';
import * as path from 'node:path';

import { run } from '../esbuild-extension-common.mts';

const srcDir = path.join(import.meta.dirname, 'src');
const outDir = path.join(import.meta.dirname, 'dist', 'browser');

async function copyTypescriptLibFiles(outDir: string): Promise<void> {
    const lib = path.dirname(require.resolve('typescript'));
    await fs.promises.cp(lib, path.join(outDir, 'typescript'), {
        recursive: true,
        filter: file => file === lib || path.dirname(file) !== lib || file.endsWith('.d.ts') ||
            path.basename(file) === 'typesMap.json' || fs.existsSync(path.join(file, 'diagnosticMessages.generated.json'))
    });
}

await Promise.all([
    // Build the browser extension entry point
    run(
        {
            platform: 'browser',
            entryPoints: { extension: path.join(srcDir, 'extension.browser.ts') },
            srcDir,
            outdir: outDir,
            additionalOptions: {
                loader: { '.wasm': 'dataurl' },
                tsconfig: path.join(import.meta.dirname, 'tsconfig.browser.json')
            }
        },
        process.argv,
        copyTypescriptLibFiles
    ),

    // Build the web tsserver worker
    run(
        {
            platform: 'browser',
            entryPoints: { 'typescript/tsserver.web': path.join(import.meta.dirname, 'web', 'src', 'webServer.ts') },
            srcDir: path.join(import.meta.dirname, 'web', 'src'),
            outdir: outDir,
            additionalOptions: {
                tsconfig: path.join(import.meta.dirname, 'web', 'tsconfig.json'),
                external: ['perf_hooks'],
                loader: { '.wasm': 'dataurl' }
            }
        },
        process.argv
    )
]);
