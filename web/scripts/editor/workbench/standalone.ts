/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as path from 'path';

import { build, type BuildConfig } from 'bun';
import tailwind from 'bun-plugin-tailwind';
import type { RawSourceMap } from 'source-map';
import { getVersion } from '@web/scripts/editor/core/getVersion';
import { webScripts, workbench } from '@web/scripts/editor/workbench/targets';

export function compileBrowser(root: string, outdir: string, minify: boolean, sourceMaps: boolean, date: string, plugins: Bun.BunPlugin[] = []) {
    const define = { VSWORK_BUILD: JSON.stringify({ commit: getVersion(root), date }) };
    return Promise.all([
        compileLocalizedScripts(outdir, sourceMaps, {
            root, target: 'browser', minify, plugins, define,
            entrypoints: webScripts.map(entry => path.join(root, `${entry}.ts`))
        }),
        compileWorkbench(workbench, root, outdir, minify, sourceMaps, plugins, define)
    ]);
}

export const fileHeader = `/*!--------------------------------------------------------
 * Copyright (C) Microsoft Corporation. All rights reserved.
 *--------------------------------------------------------*/`;

export async function compileWorkbench(
    entry: string,
    root: string,
    outdir: string,
    minify: boolean,
    sourceMaps: boolean,
    plugins: Bun.BunPlugin[],
    define?: BuildConfig['define']
) {
    const assets = new Map<string, string>();
    const media = path.posix.relative(path.posix.dirname(entry), 'media');
    const assetPlugin: Bun.BunPlugin = {
        name: 'workbench-media',
        setup(builder) {
            builder.onResolve({ filter: /\.(png|svg|ttf|sh)$/ }, (args) => {
                const source =
                    args.path === './codicon.ttf' && path.basename(args.importer) === 'codicon.css'
                        ? require.resolve('@vscode/codicons/dist/codicon.ttf')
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
    const outputs = await compileLocalizedScripts(outdir, sourceMaps, {
        root,
        minify,
        entrypoints: [path.join(root, `${entry}.ts`)],
        target: 'browser',
        plugins: [...plugins, assetPlugin, tailwind],
        define,
        cssTarget: 'esnext'
    });
    for (const [name, source] of assets) {
        outputs.push({
            path: path.join(outdir, 'media', name),
            contents: Buffer.from(await Bun.file(source).arrayBuffer()),
            text: ''
        });
    }
    return outputs;
}

export async function compileLocalizedScripts(
    outdir: string,
    sourceMaps: boolean,
    options: Pick<
        BuildConfig,
        'entrypoints' | 'root' | 'target' | 'plugins' | 'minify' | 'cssTarget' | 'files' | 'tsconfig' | 'define'
    >
) {
    const { outputs, logs, success } = await build({
        tsconfig: path.resolve(import.meta.dirname, '../../../tsconfig.editor.json'),
        ...options,
        external: options.cssTarget ? [] : ['*.css'],
        packages: 'external',
        banner: fileHeader,
        sourcemap: sourceMaps ? 'linked' : 'none',
        inputSourcemaps: sourceMaps,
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
            let text = await output.text();
            if (output.path.endsWith('.css')) {
                text = `${fileHeader}\n${text}`;
            }
            if (output.kind === 'sourcemap') {
                // In-memory builds use the working directory as the source map base.
                const map = JSON.parse(text) as RawSourceMap;
                if (output.path.endsWith('.css.map')) {
                    map.mappings = ';'.repeat(fileHeader.split('\n').length) + map.mappings;
                }
                map.sources = map.sources.map((source) =>
                    path.relative(path.dirname(destination), source).replaceAll('\\', '/')
                );
                text = JSON.stringify(map);
            }
            return { path: destination, text, contents: Buffer.from(text) };
        })
    );
}
