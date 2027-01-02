/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as path from 'path';

import { build, type BuildConfig } from 'bun';
import tailwind from 'bun-plugin-tailwind';
import svelte from '@web/scripts/svelte';
import { getVersion } from '@web/scripts/metadata';
import { workbench, workers } from '@web/scripts/editor/workbench/targets';

export function compileBrowser(root: string, outdir: string, date: string, localization: Bun.BunPlugin) {
    const define = { VSWORK_BUILD: JSON.stringify({ commit: getVersion(root), date }) };
    return Promise.all([
        compileLocalizedScripts(outdir, {
            root, target: 'browser', minify: true, plugins: [localization], define,
            entrypoints: workers.map(entry => path.join(root, `${entry}.ts`))
        }),
        compileWorkbench(workbench, root, outdir, [localization], define)
    ]);
}

export const fileHeader = `/*!--------------------------------------------------------
 * Copyright (C) Microsoft Corporation. All rights reserved.
 *--------------------------------------------------------*/`;

export async function compileWorkbench(
    entry: string,
    root: string,
    outdir: string,
    plugins: Bun.BunPlugin[] = [],
    define?: BuildConfig['define']
) {
    const assets = new Map<string, string>();
    const media = path.posix.relative(path.posix.dirname(entry), 'media');
    const assetPlugin: Bun.BunPlugin = {
        name: 'workbench-media',
        setup(builder) {
            builder.onResolve({ filter: /\.(png|svg|ttf|sh)$/ }, (args) => {
                const source =
                    args.path === '@vscode/codicons/dist/codicon.ttf'
                        ? require.resolve(args.path)
                        : path.resolve(path.dirname(args.importer), args.path);
                const name = path.basename(source);
                if (assets.has(name) && assets.get(name) !== source) {
                    throw new Error(`Duplicate workbench asset: ${name}`);
                }
                assets.set(name, source);
                return { path: `${media}/${name}`, external: true };
            });
        }
    };
    const outputs = await compileLocalizedScripts(outdir, {
        root,
        minify: true,
        entrypoints: [path.join(root, `${entry}.ts`)],
        target: 'browser',
        plugins: [...plugins, assetPlugin, svelte, tailwind],
        define,
        cssTarget: 'esnext'
    });
    for (const [name, source] of assets) {
        outputs.push({
            path: path.join(outdir, 'media', name),
            contents: await Bun.file(source).bytes()
        });
    }
    return outputs;
}

export async function compileLocalizedScripts(
    outdir: string,
    options: Pick<
        BuildConfig,
        'entrypoints' | 'root' | 'target' | 'plugins' | 'minify' | 'cssTarget' | 'files' | 'tsconfig' | 'define'
    >
) {
    const { outputs, logs, success } = await build({
        tsconfig: path.resolve(import.meta.dirname, '../../../tsconfig.json'),
        ...options,
        external: options.cssTarget ? ['module'] : ['module', '*.css'],
        banner: fileHeader,
        throw: false
    });
    // Bun preserves ::highlight with cssTarget esnext but still warns about the selector.
    const errors = logs.filter(
        (log) =>
            !success ||
            options.cssTarget !== 'esnext' ||
            log.message !== `Invalid selector. Unsupported pseudo-class or pseudo-element 'highlight'`
    );
    if (!success || errors.length) {
        throw new AggregateError(errors, errors.map((log) => log.message).join('\n'));
    }
    return Promise.all(
        outputs.map(async (output) => {
            const destination = path.join(outdir, output.path);
            if (output.path.endsWith('.css')) {
                return { path: destination, contents: `${fileHeader}\n${await output.text()}` };
            }
            const contents = output.path.endsWith('.js') ? await output.text() : new Uint8Array(await output.arrayBuffer());
            return { path: destination, contents };
        })
    );
}
