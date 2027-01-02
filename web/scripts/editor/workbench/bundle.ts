/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';

import { getGitCommitDate } from '@web/scripts/editor/core/date';
import { Transpiler } from 'bun';

import { createNLSCollector, finalizeNLS, nlsPlugin, postProcessNLS } from '@web/scripts/editor/workbench/nls-plugin';
import { convertPrivateFields, type ConvertPrivateFieldsResult } from '@web/scripts/editor/workbench/private-to-property';
import { copyResources } from '@web/scripts/editor/workbench/resources';
import { compileBrowser } from '@web/scripts/editor/workbench/standalone';
import { optimizeSvgFiles } from '@web/scripts/editor/workbench/svg';
import { workers } from '@web/scripts/editor/workbench/targets';

const root = path.resolve(import.meta.dirname, '../../../src');

export async function bundleToOutput(outDir: string) {
    const target = 'web';
    const outDirPath = path.resolve(outDir);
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
    const localization = nlsPlugin({ baseDir: root, collector: nlsCollector });

    const buildResults = await compileBrowser(root, outDirPath, buildDate, localization);

    report('entry points');

    const indexMap = await finalizeNLS(nlsCollector, outDirPath);
    report('localization messages');

    // Post-process and write all output files
    const mangleStats: { file: string; result: ConvertPrivateFieldsResult }[] = [];
    const syntaxErrors: string[] = [];
    const parser = new Transpiler({ loader: 'js' });
    for (const files of buildResults) {
        for (const file of files) {
            await fs.promises.mkdir(path.dirname(file.path), { recursive: true });

            if (typeof file.contents === 'string' && file.path.endsWith('.js')) {
                const result = convertPrivateFields(file.contents, file.path);
                if (result.editCount > 0) {
                    mangleStats.push({ file: path.relative(outDirPath, file.path), result });
                }
                const content = indexMap.size ? postProcessNLS(result.code, indexMap) : result.code;

                // Check the edited ESM in memory. Only diagnostics are needed.
                if (content !== file.contents) {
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

    await copyResources(root, outDirPath);
    await optimizeSvgFiles(outDirPath);
    report('validation and assets');
    console.log(`[bundle:web] Done in ${Date.now() - start}ms (${workers.length + 1} bundles)`);
}
