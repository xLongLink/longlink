/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import path from 'node:path';

import { watchBuild } from '../core/watchBuild.ts';
import type { BuildConfig } from 'bun';

import { runBuildTask } from './buildEvents.mts';

export interface RunConfig {
    readonly srcDir: string;
    readonly outdir: string;
    readonly entryPoints: string[] | Record<string, string>;
    readonly additionalOptions?: Pick<BuildConfig, 'plugins' | 'tsconfig' | 'loader' | 'external'>;
    readonly additionalWatchPaths?: readonly string[];
    readonly beforeBuild?: () => unknown;
}

export function runBuild(
    config: RunConfig,
    baseOptions: Omit<BuildConfig, 'entrypoints'>,
    args: string[],
    didBuild?: (outDir: string) => unknown
): Promise<void> {
    return runBundle(config, args, async (outdir) => {
        const entries = Array.isArray(config.entryPoints)
            ? config.entryPoints.map((file) => [path.parse(file).name, file])
            : Object.entries(config.entryPoints);
        const builds = await Promise.all(
            entries.map(([name, file]) =>
                Bun.build({
                    ...baseOptions,
                    ...config.additionalOptions,
                    plugins: [...(baseOptions.plugins ?? []), ...(config.additionalOptions?.plugins ?? [])],
                    entrypoints: [file],
                    naming: { entry: `${name}.js` },
                    throw: false
                })
            )
        );
        if (builds.some((build) => !build.success || build.logs.length)) {
            throw new AggregateError(
                builds.flatMap((build) => build.logs),
                'Extension bundle diagnostics'
            );
        }
        await Promise.all(
            builds
                .flatMap((build) => build.outputs)
                .map(async (output) => {
                    const destination = path.join(outdir, output.path);
                    if (output.kind === 'sourcemap') {
                        // In-memory builds resolve sources from the working directory.
                        const map: unknown = await output.json();
                        if (
                            !map ||
                            typeof map !== 'object' ||
                            !('sources' in map) ||
                            !Array.isArray(map.sources) ||
                            !map.sources.every((source: unknown): source is string => typeof source === 'string')
                        ) {
                            throw new Error(`Invalid source map: ${output.path}`);
                        }
                        map.sources = map.sources.map((source) =>
                            !path.isAbsolute(source) && URL.canParse(source)
                                ? source
                                : path.relative(path.dirname(destination), source).replaceAll('\\', '/')
                        );
                        await Bun.write(destination, JSON.stringify(map));
                    } else {
                        await Bun.write(destination, output);
                    }
                })
        );
        await didBuild?.(outdir);
    });
}

export async function runBundle(
    config: RunConfig,
    args: string[],
    bundle: (outdir: string) => Promise<void>
): Promise<void> {
    const index = args.indexOf('--outputRoot');
    const outdir = index < 0 ? config.outdir : path.join(args[index + 1], path.basename(config.outdir));
    const build = () => runBuildTask(async () => {
        await config.beforeBuild?.();
        await bundle(outdir);
    });
    if (args.includes('--watch')) {
        const source = path.resolve(config.srcDir);
        const output = path.resolve(outdir);
        await watchBuild(
            source,
            build,
            (file, root) => {
                if (file === output || file.startsWith(output + path.sep)) {
                    return false;
                }
                return (
                    root !== source ||
                    !path
                        .relative(root, file)
                        .split(path.sep)
                        .some((part) => part === 'dist' || part === 'out')
                );
            },
            config.additionalWatchPaths
        );
    } else {
        try {
            await build();
        } catch (error) {
            console.error(error);
            process.exitCode = 1;
        }
    }
}
