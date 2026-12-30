/* SPDX-License-Identifier: MIT */

import { globSync } from 'node:fs';
import path from 'node:path';

import { checkProject } from './watch.mts';

const root = path.resolve(import.meta.dirname, '../../extensions');

async function bundle(script: string, watch: boolean) {
    const child = Bun.spawn([process.execPath, path.join(root, script), ...(watch ? ['--watch'] : [])], {
        cwd: root, stdout: 'inherit', stderr: 'inherit'
    });
    const code = await child.exited;
    if (code !== 0) throw new Error(`${script} exited with code ${code}`);
}

const media = [
    ['ipynb/esbuild.notebook.mts', 'ipynb/notebook-src'],
    ['markdown-language-features/esbuild.notebook.mts', 'markdown-language-features/notebook'],
    ['markdown-language-features/esbuild.webview.mts', 'markdown-language-features/preview-src'],
    ['markdown-language-features/esbuild.markdownEditor.mts', 'markdown-language-features/markdown-editor-src'],
    ['markdown-language-features/esbuild.mermaid.mts', 'markdown-language-features/mermaid-src']
];

export async function buildExtensionMedia(watch: boolean) {
    await Promise.all(media.flatMap(([script, directory]) => [
        bundle(script, watch),
        checkProject(path.join(root, directory, 'tsconfig.json'), watch)
    ]));
}

if (import.meta.main) {
    const watch = process.argv.includes('--watch');
    const discover = (pattern: string) => globSync(pattern, { cwd: root, exclude: ['node_modules/**'] });
    await Promise.all([
        ...discover('*/esbuild.browser.mts').map(script => bundle(script, watch)),
        ...discover('*/{,client/,server/}tsconfig.browser.json').map(config =>
            checkProject(path.join(root, config), watch)
        )
    ]);
}
