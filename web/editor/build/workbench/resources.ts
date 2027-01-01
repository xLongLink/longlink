/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';

import { copyFile } from '@web/editor/build/core/transpile.ts';
import { type RawSourceMap, SourceMapConsumer } from 'source-map';

import { rewriteSourceMappingURL } from '@web/editor/build/workbench/source-map-url.ts';

const uiResources = [
    'vs/workbench/services/themes/media/**/*',
    'vs/workbench/services/language/media/**/*',
    'vs/editor/common/languages/highlights/*.scm',
    'vs/editor/common/languages/injections/*.scm',

    'vs/workbench/browser/media/code-icon.svg',
    'vs/workbench/browser/parts/editor/media/letterpress*.svg',
    'vs/workbench/contrib/webview/browser/pre/*.html',
    'vs/workbench/contrib/webview/browser/pre/*.js',
    'vs/platform/accessibilitySignal/browser/media/*.mp3',
    'vs/workbench/services/extensionManagement/common/media/*.{svg,png}'
];

export function getResourcePaths(srcDir: string): string[] {
    return fs
        .globSync(uiResources, { cwd: srcDir, exclude: ['**/test/**', '**/*-dev.html'], withFileTypes: true })
        .filter((file) => file.isFile())
        .map((file) => path.relative(srcDir, path.join(file.parentPath, file.name)).replaceAll('\\', '/'))
        .sort();
}

/**
 * Copies curated production resources, minifying JavaScript only when requested.
 * Bundled/generated outputs and development copies never pass through this stage.
 */
export async function copyResources(
    srcDir: string,
    outDir: string,
    minify: boolean,
    sourceMapBaseUrl?: string
): Promise<void> {
    console.log(`[resources] Copying to ${outDir}...`);
    const files = getResourcePaths(srcDir);
    for (const file of files) {
        try {
            const srcPath = path.resolve(srcDir, file);
            const destPath = path.resolve(outDir, file);
            if (minify && /\.(?:cjs|mjs|js)$/.test(file)) {
                await minifyJavaScriptResource(srcPath, destPath, file, sourceMapBaseUrl);
            } else {
                await copyFile(srcPath, destPath);
            }
        } catch (error) {
            throw new Error(
                `[resources] Failed to process '${file}': ${error instanceof Error ? error.message : String(error)}`,
                { cause: error }
            );
        }
    }
    console.log(`[resources] Copied ${files.length} files`);
}

async function minifyJavaScriptResource(
    srcPath: string,
    destPath: string,
    relativePath: string,
    sourceMapBaseUrl?: string
): Promise<void> {
    const source = await fs.promises.readFile(srcPath, 'utf8');
    const header = source.match(/^\s*(?:#![^\n]*\n\s*)?(?<header>\/\*[\s\S]*?\*\/)/)?.groups?.header;
    // The standard source copyright header is not a legal comment.
    const banner =
        header && /\b(?:copyright|license[ds]?)\b/i.test(header) && !/^\/\*!|@license\b|@preserve\b/.test(header)
            ? [`--banner=${header}`]
            : [];

    // Bun silently ignores unreadable input maps. Validate them before writing output.
    const reference = source.match(/(?:\/\/|\/\*)[#@]\s*sourceMappingURL=([^\s*]+)\s*(?:\*\/)?\s*$/)?.[1];
    if (reference) {
        const inline = /^data:application\/json(?:;charset=[^;,]+)?;base64,(.*)$/i.exec(reference);
        if (!inline && /^[a-z][\w+.-]*:/i.test(reference)) {
            throw new Error('Unsupported source map URL');
        }
        const data = inline
            ? Buffer.from(inline[1], 'base64').toString()
            : await fs.promises.readFile(path.resolve(path.dirname(srcPath), reference), 'utf8');
        new SourceMapConsumer(JSON.parse(data) as RawSourceMap).eachMapping(() => {});
    }

    // The CLI's --no-bundle preserves classic script globals and CommonJS wrapper semantics.
    await Bun.$`${process.execPath} build --no-bundle --minify --legal-comments=inline --input-sourcemaps --sourcemap=linked ${banner} --outfile=${destPath} ${srcPath}`.quiet();
    if (sourceMapBaseUrl) {
        const output = await Bun.file(destPath).text();
        await Bun.write(destPath, rewriteSourceMappingURL(output, relativePath, sourceMapBaseUrl.replace(/\/$/, '')));
    }
}
