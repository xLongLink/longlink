/* SPDX-License-Identifier: MIT */

import { mkdir, mkdtempDisposable } from 'node:fs/promises';
import { resolve } from 'node:path';

import { $ } from 'bun';

import { engines } from '@web/editor/artcraft/build/manifest.ts';

await mkdir('.build', { recursive: true });
await using target = await mkdtempDisposable('.build/artcraft-');
await mkdir(`${target.path}/out/vs`, { recursive: true });
await $`bash ${import.meta.dir}/install.sh ${target.path}`;
for (const id of Object.keys(engines)) {
    const base = resolve(target.path, `out/vs/artcraft/${id}/${id}`);
    const bindings: unknown = await import(`${base}.js`);
    const wasm = await Bun.file(`${base}_bg.wasm`).arrayBuffer();
    if (
        !bindings ||
        typeof bindings !== 'object' ||
        !('default' in bindings) ||
        typeof bindings.default !== 'function' ||
        !WebAssembly.validate(wasm)
    ) {
        throw new Error(`Invalid ArtCraft engine: ${id}`);
    }
}
