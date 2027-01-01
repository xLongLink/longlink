import { copyFile, mkdir, rm } from 'node:fs/promises';

import { buildBrowserLibraries } from '@web/scripts/editor/core/browserLibraries';
import { copyCodicons } from '@web/scripts/editor/core/codicons';
import { copyRuntime } from '@web/scripts/editor/runtime';
import { bundleToOutput } from '@web/scripts/editor/workbench/bundle';

export async function buildEditor(directory = 'build/editor') {
    await rm(directory, { recursive: true, force: true });
    await mkdir(directory, { recursive: true });
    copyCodicons();
    await buildBrowserLibraries();
    await bundleToOutput(`${directory}/out`);
    await Promise.all([
        copyRuntime(directory),
        copyFile('../LICENSE', `${directory}/LICENSE`),
        copyFile('../ide/install.sh', `${directory}/install.sh`),
        Bun.build({
            entrypoints: ['src/workspace.html'],
            outdir: directory,
            target: 'browser',
            minify: true,
            define: { VSWORK_DEV: 'false' }
        })
    ]);
}

if (import.meta.main) {
    await buildEditor();
}
