/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { cp, stat } from 'node:fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

import { buildWebview } from '../../build/extensions/webview.mts';
import { markdownEditorOverridePlugin, resolveMarkdownEditorPackage } from './scripts/markdownEditorPackage.mts';

const editorPackage = await resolveMarkdownEditorPackage();
if (editorPackage.directory) {
    console.log(`Markdown editor package override: ${editorPackage.directory}`);
}
const fonts = fileURLToPath(new URL('fonts/', import.meta.resolve('katex/dist/katex.min.css')));
const updatePackageJsonModuleUrl = new URL('./scripts/updateMarkdownEditorPackageJson.mts', import.meta.url);
const updatePackageJsonModulePath = fileURLToPath(updatePackageJsonModuleUrl);
const taskProgressBuildModuleUrl = new URL('./scripts/buildTaskProgressHtml.mts', import.meta.url);
const taskProgressBuildModulePath = fileURLToPath(taskProgressBuildModuleUrl);

async function updateMarkdownEditorPackageJsonFile(): Promise<unknown> {
    const version = (await stat(updatePackageJsonModulePath)).mtimeMs;
    const module = (await import(
        `${updatePackageJsonModuleUrl.href}?version=${version}`
    )) as typeof import('./scripts/updateMarkdownEditorPackageJson.mts');
    return module.updateMarkdownEditorManifestFiles(process.argv.includes('--check-manifest') ? 'check' : 'write');
}

await buildWebview(
    import.meta.dirname,
    'markdown-editor-src',
    'markdown-editor-out',
    ['editor.ts'],
    {
        additionalWatchPaths: [
            editorPackage.directory ?? path.dirname(fileURLToPath(editorPackage.commandsUrl)),
            path.dirname(fileURLToPath(import.meta.resolve('@vscode/web-editors'))),
            path.dirname(fileURLToPath(import.meta.resolve('@vscode/hubrpc'))),
            updatePackageJsonModulePath,
            fileURLToPath(new URL('./scripts/markdownEditorPackage.mts', import.meta.url)),
            taskProgressBuildModulePath
        ],
        beforeBuild: updateMarkdownEditorPackageJsonFile,
        plugins: [
            ...(editorPackage.directory ? [markdownEditorOverridePlugin(editorPackage.directory)] : []),
            {
                name: 'task-progress-html',
                setup(build) {
                    build.onLoad({ filter: /taskProgress\.html$/ }, async ({ path: htmlPath }) => {
                        const version = (await stat(taskProgressBuildModulePath)).mtimeMs;
                        const module = (await import(
                            `${taskProgressBuildModuleUrl.href}?version=${version}`
                        )) as typeof import('./scripts/buildTaskProgressHtml.mts');
                        return { contents: await module.buildTaskProgressHtml(path.dirname(htmlPath)), loader: 'text' };
                    });
                }
            }
        ],
        splitting: true,
        // The webview CSP requires font files, and @vscode/diff only imports fs in Node.
        external: ['fonts/*', 'node:fs/promises'],
        loader: { '.ttf': 'file', '.svg': 'file' }
    },
    (outdir) => cp(fonts, path.join(outdir, 'fonts'), { recursive: true })
);
