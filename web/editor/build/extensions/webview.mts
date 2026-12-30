/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'node:path';

import type { BuildConfig } from 'bun';

import { runBundle, type RunConfig } from './bundle.mts';

type WebviewOptions = Pick<
    BuildConfig,
    'format' | 'external' | 'plugins' | 'loader' | 'files' | 'splitting' | 'cssTarget'
>;

export async function bundleScripts(entrypoints: string[], options: WebviewOptions) {
    const { outputs, logs } = await Bun.build({
        entrypoints,
        target: 'browser',
        minify: true,
        naming: { entry: '[name].[ext]' },
        ...options
    });
    if (logs.length) {
        throw new AggregateError(logs, 'Webview bundle diagnostics');
    }
    return outputs;
}

export function buildWebview(
    root: string,
    source: string,
    output: string,
    entries: string[],
    {
        beforeBuild,
        additionalWatchPaths,
        ...options
    }: WebviewOptions & Pick<RunConfig, 'beforeBuild' | 'additionalWatchPaths'> = {},
    didBuild?: (outdir: string) => unknown
): Promise<void> {
    const srcDir = path.join(root, source);
    const entryPoints = entries.map((entry) => path.resolve(srcDir, entry));
    return runBundle(
        { srcDir, entryPoints, outdir: path.join(root, output), beforeBuild, additionalWatchPaths },
        process.argv,
        async (outdir) => {
            const outputs = await bundleScripts(entryPoints, options);
            await Promise.all(outputs.map((file) => Bun.write(path.join(outdir, file.path), file)));
            await didBuild?.(outdir);
        }
    );
}
