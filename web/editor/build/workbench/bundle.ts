/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';

import { getGitCommitDate } from '../core/date.ts';
import { getVersion } from '../core/getVersion.ts';
import { Transpiler } from 'bun';
import type { RawSourceMap } from 'source-map';

import packageJson from '../../package.json' with { type: 'json' };
import product from '../../product.json' with { type: 'json' };
import { createNLSCollector, finalizeNLS, nlsPlugin, postProcessNLS } from './nls-plugin.ts';
import { fileContentMapperPlugin } from './plugins.ts';
import { adjustSourceMap, convertPrivateFields, type ConvertPrivateFieldsResult } from './private-to-property.ts';
import { copyResources } from './resources.ts';
import { rewriteSourceMappingURL } from './source-map-url.ts';
import { compileBrowser } from './standalone.ts';
import { optimizeSvgFiles } from './svg.ts';
import { webScripts } from './targets.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const commit = getVersion(REPO_ROOT);
const quality = (product as { quality?: string }).quality;
const version = quality && quality !== 'stable' ? `${packageJson.version}-${quality}` : packageJson.version;

export async function bundleToOutput(outDir: string, doMinify = true, sourceMapBaseUrl?: string) {
    const target = 'web';
    const root = path.join(REPO_ROOT, 'src');
    const outDirPath = path.join(REPO_ROOT, outDir);
    await fs.promises.rm(outDirPath, { recursive: true, force: true });

    await fs.promises.mkdir(outDirPath, { recursive: true });
    const buildDate = getGitCommitDate();
    await fs.promises.writeFile(path.join(outDirPath, 'date'), buildDate, 'utf8');

    console.log(`[bundle:${target}] ${root} → ${outDir}`);
    const start = Date.now();
    let previous = start;
    function report(stage: string) {
        const now = Date.now();
        console.log(`[bundle:${target}] ${stage}: ${now - previous}ms`);
        previous = now;
    }

    const nlsCollector = createNLSCollector();
    const sourceMaps = !!sourceMapBaseUrl;
    const localization = nlsPlugin({ baseDir: root, collector: nlsCollector }, sourceMaps);

    const plugins = [localization, fileContentMapperPlugin(version, commit, buildDate)];
    const buildResults = await compileBrowser(root, outDirPath, doMinify, sourceMaps, plugins);

    report('entry points');

    const { indexMap } = await finalizeNLS(nlsCollector, outDirPath);
    report('localization metadata');

    // Post-process and write all output files
    const mangleStats: { file: string; result: ConvertPrivateFieldsResult }[] = [];
    // Map from JS file path to pre-mangle content + edits, for source map adjustment
    const mangleEdits = new Map<
        string,
        { preMangleCode: string; edits: readonly import('./private-to-property.ts').TextEdit[] }
    >();
    // Map from JS file path to pre-NLS content + edits, for source map adjustment
    const nlsEdits = new Map<
        string,
        { preNLSCode: string; edits: readonly import('./private-to-property.ts').TextEdit[] }
    >();
    // Adjust maps only after collecting all NLS and private field edits.
    const deferredMaps: { path: string; text: string; contents: Uint8Array }[] = [];
    const syntaxErrors: string[] = [];
    const parser = new Transpiler({ loader: 'js' });
    for (const files of buildResults) {
        for (const file of files) {
            await fs.promises.mkdir(path.dirname(file.path), { recursive: true });

            if (file.path.endsWith('.js') || file.path.endsWith('.css')) {
                let content = file.text;

                // Convert private fields before NLS so edit offsets match the original bundle.
                if (file.path.endsWith('.js') && doMinify) {
                    const preMangleCode = content;
                    const mangleResult = convertPrivateFields(content, file.path);
                    content = mangleResult.code;
                    if (mangleResult.editCount > 0) {
                        mangleStats.push({ file: path.relative(outDirPath, file.path), result: mangleResult });
                        mangleEdits.set(file.path, { preMangleCode, edits: mangleResult.edits });
                    }
                }

                // Apply NLS post-processing if enabled (JS only)
                if (file.path.endsWith('.js') && indexMap.size > 0) {
                    const preNLSCode = content;
                    const nlsResult = postProcessNLS(content, indexMap, false);
                    content = nlsResult.code;
                    if (nlsResult.edits.length > 0) {
                        nlsEdits.set(file.path, { preNLSCode, edits: nlsResult.edits });
                    }
                }

                // Rewrite sourceMappingURL to CDN URL if configured
                content = rewriteSourceMappingURL(content, path.relative(outDirPath, file.path), sourceMapBaseUrl);

                // Check the edited ESM in memory. Only diagnostics are needed.
                if (mangleEdits.has(file.path) || nlsEdits.has(file.path)) {
                    const relative = path.relative(outDirPath, file.path);
                    try {
                        // Enforce module syntax even when tree shaking removed all imports and exports.
                        parser.scan(`${content}\nexport {};`);
                    } catch (error) {
                        for (const diagnostic of error instanceof AggregateError ? error.errors : [error]) {
                            const position = diagnostic instanceof BuildMessage && diagnostic.position;
                            const location = position ? `:${position.line}:${position.column}` : '';
                            syntaxErrors.push(`${relative}${location}: ${diagnostic}`);
                        }
                    }
                }
                await fs.promises.writeFile(file.path, content);
            } else if (file.path.endsWith('.map')) {
                // Defer .map processing until all .js files have been handled
                deferredMaps.push({ path: file.path, text: file.text, contents: file.contents });
            } else {
                // Write other files (assets, etc.) as-is
                await fs.promises.writeFile(file.path, file.contents);
            }
        }
    }

    if (syntaxErrors.length) {
        throw new Error(`[bundle] Syntax errors in post-processed JS files:\n${syntaxErrors.sort().join('\n')}`);
    }

    report('post-processing');

    // Second pass: process deferred .map files now that all mangle/NLS edits
    // have been collected from .js processing above.
    for (const mapFile of deferredMaps) {
        const jsPath = mapFile.path.replace(/\.map$/, '');
        const mangle = mangleEdits.get(jsPath);
        const nls = nlsEdits.get(jsPath);

        if (mangle || nls) {
            let mapJson = JSON.parse(mapFile.text) as RawSourceMap;
            if (mangle) {
                mapJson = adjustSourceMap(mapJson, mangle.preMangleCode, mangle.edits);
            }
            if (nls) {
                mapJson = adjustSourceMap(mapJson, nls.preNLSCode, nls.edits);
            }
            await fs.promises.writeFile(mapFile.path, JSON.stringify(mapJson));
        } else {
            await fs.promises.writeFile(mapFile.path, mapFile.contents);
        }
    }

    if (deferredMaps.length) {
        report('source maps');
    }

    // Log mangle-privates stats
    if (mangleStats.length > 0) {
        let totalClasses = 0;
        let totalFields = 0;
        let totalEdits = 0;
        let totalElapsed = 0;
        for (const { file, result } of mangleStats) {
            console.log(
                `[mangle-privates] ${file}: ${result.classCount} classes, ${result.fieldCount} fields, ${result.editCount} edits, ${result.elapsed}ms`
            );
            totalClasses += result.classCount;
            totalFields += result.fieldCount;
            totalEdits += result.editCount;
            totalElapsed += result.elapsed;
        }
        console.log(
            `[mangle-privates] Total: ${totalClasses} classes, ${totalFields} fields, ${totalEdits} edits, ${totalElapsed}ms`
        );
    }

    await copyResources(root, outDirPath, doMinify, sourceMapBaseUrl);
    await optimizeSvgFiles(outDirPath, doMinify);
    report('validation and assets');
    console.log(`[bundle:web] Done in ${Date.now() - start}ms (${webScripts.length + 1} bundles)`);
}
