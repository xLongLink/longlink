/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * @fileoverview Common build script for extensions.
 */
import path from 'node:path';

import type { BuildConfig } from 'bun';

import { runBuild, type RunConfig } from '../build/extensions/bundle.mts';

interface ExtensionRunConfig extends RunConfig {
    readonly platform: 'node' | 'browser';
    readonly format?: 'cjs' | 'esm';
}

function resolveBaseOptions(config: ExtensionRunConfig): Omit<BuildConfig, 'entrypoints'> {
    const options: Omit<BuildConfig, 'entrypoints'> = {
        target: config.platform,
        minify: true,
        sourcemap: 'linked',
        external: ['vscode'],
        format: config.format ?? 'cjs',
        banner: config.format === 'esm' ? undefined : `'use strict';`,
        plugins: [
            {
                name: 'extension-dependencies',
                setup(build) {
                    // The UMD entry passes require through a factory, hiding its relative imports.
                    build.onResolve({ filter: /^jsonc-parser$/ }, (args) => {
                        const entry = Bun.resolveSync(args.path, path.dirname(args.importer));
                        return { path: entry.replace(/[/\\]umd[/\\]main\.js$/, `${path.sep}esm${path.sep}main.js`) };
                    });
                    if (config.platform === 'browser') {
                        build.onResolve({ filter: /^path$/ }, () => ({ path: require.resolve('path-browserify') }));
                    }
                }
            }
        ]
    };

    if (config.platform === 'node') {
        options.define =
            config.format === 'esm'
                ? { __dirname: 'import.meta.dirname', __filename: 'import.meta.filename' }
                : { __dirname: 'module.path', __filename: 'module.filename' };
    } else {
        options.define = {
            __dirname: 'globalThis.__dirname',
            __filename: 'globalThis.__filename',
            'import.meta.url': 'self.location.href',
            'process.platform': JSON.stringify('web'),
            'process.env': JSON.stringify({}),
            'process.env.BROWSER_ENV': JSON.stringify('true')
        };
    }

    return options;
}

export async function run(
    config: ExtensionRunConfig,
    args: string[],
    didBuild?: (outDir: string) => unknown
): Promise<void> {
    return runBuild(config, resolveBaseOptions(config), args, didBuild);
}
