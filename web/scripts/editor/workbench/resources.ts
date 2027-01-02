/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';

import { copyFile } from '@web/scripts/editor/core/transpile';

const externalResources = [
    'workbench/services/themes/media/**/*',
    'workbench/services/language/media/**/*',
    'editor/common/languages/highlights/*.scm',
    'editor/common/languages/injections/*.scm',
    'workbench/contrib/webview/browser/pre/*.html',
    'workbench/contrib/webview/browser/pre/*.js',
    'platform/accessibilitySignal/browser/media/*.mp3',
    'workbench/services/extensionManagement/common/media/*.{svg,png}'
];

export function getResourcePaths(srcDir: string): string[] {
    return globResources(srcDir, [
        ...externalResources,
        'ui/workbench/media/code-icon.svg',
        'ui/workbench/parts/editor/media/letterpress*.svg'
    ]);
}

function globResources(srcDir: string, patterns: string[]): string[] {
    return fs
        .globSync(patterns, { cwd: srcDir, exclude: ['**/test/**', '**/*-dev.html'], withFileTypes: true })
        .filter((file) => file.isFile())
        .map((file) => path.relative(srcDir, path.join(file.parentPath, file.name)).replaceAll('\\', '/'))
        .sort();
}

/**
 * Copies curated production resources and minifies JavaScript.
 * Bundled/generated outputs and development copies never pass through this stage.
 */
export async function copyResources(srcDir: string, outDir: string): Promise<void> {
    console.log(`[resources] Copying to ${outDir}...`);
    const files = globResources(srcDir, externalResources);
    for (const file of files) {
        try {
            const srcPath = path.resolve(srcDir, file);
            const destPath = path.resolve(outDir, file);
            if (/\.(?:cjs|mjs|js)$/.test(file)) {
                await minifyJavaScriptResource(srcPath, destPath);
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

async function minifyJavaScriptResource(srcPath: string, destPath: string): Promise<void> {
    const source = await fs.promises.readFile(srcPath, 'utf8');
    const header = source.match(/^\s*(?:#![^\n]*\n\s*)?(?<header>\/\*[\s\S]*?\*\/)/)?.groups?.header;
    // The standard source copyright header is not a legal comment.
    const banner =
        header && /\b(?:copyright|license[ds]?)\b/i.test(header) && !/^\/\*!|@license\b|@preserve\b/.test(header)
            ? [`--banner=${header}`]
            : [];

    await Bun.$`${process.execPath} build --no-bundle --minify --legal-comments=inline --sourcemap=linked ${banner} --outfile=${destPath} ${srcPath}`.quiet();
}
