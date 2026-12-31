import { copyFile, mkdir, rm } from 'node:fs/promises';

import { $ } from 'bun';

import { copyRuntime } from './build/runtime';
import { buildBrowserLibraries } from './build/core/browserLibraries';
import { copyCodicons } from './build/core/codicons';
import { bundleToOutput } from './build/workbench/bundle';

export async function build() {
    await rm('dist', { recursive: true, force: true });
    await mkdir('dist');
    copyCodicons();
    await buildBrowserLibraries();
    await bundleToOutput('dist/out');
    await Promise.all([
        copyRuntime('dist'),
        copyFile('../../LICENSE.editor', 'dist/LICENSE'),
        copyFile('../../ide/install.sh', 'dist/install.sh'),
        $`bash artcraft/build/install.sh dist`,
        Bun.build({ entrypoints: ['src/index.html'], outdir: 'dist', target: 'browser', minify: true, splitting: true, define: { VSWORK_DEV: 'false' } })
    ]);
}

if (import.meta.main) {
    await build();
}
