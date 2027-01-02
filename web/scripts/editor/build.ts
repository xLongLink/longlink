import { copyFile, mkdir, rm } from 'node:fs/promises';

import { copyRuntime } from '@web/scripts/editor/runtime';
import { bundleToOutput } from '@web/scripts/editor/workbench/bundle';

export async function buildEditor(root = 'build') {
    const directory = `${root}/editor`;
    await rm(directory, { recursive: true, force: true });
    await mkdir(directory, { recursive: true });
    await bundleToOutput(`${directory}/out`);
    await Promise.all([
        copyRuntime(directory),
        copyFile('../LICENSE', `${directory}/LICENSE`),
        copyFile('../ide/install.sh', `${root}/install.sh`),
        Bun.build({
            entrypoints: ['src/workspace.html'],
            outdir: directory,
            target: 'browser',
            minify: true
        })
    ]);
}

if (import.meta.main) {
    await buildEditor();
}
