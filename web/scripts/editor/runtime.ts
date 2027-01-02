/* SPDX-License-Identifier: MIT */

import { realpathSync } from 'node:fs';
import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

import { file, Glob, write } from 'bun';

import { mapWithConcurrency, MAX_CONCURRENT_FILE_OPERATIONS, UTF8_BOM } from '@web/scripts/editor/core/transpile';
import { runtimeAssets } from '@web/scripts/editor/workbench/targets';

export function runtimeFiles(modules = path.resolve(import.meta.dir, '../../node_modules')) {
    const files = new Map<string, string>();
    for (const [name, patterns] of Object.entries(runtimeAssets)) {
        const source = realpathSync(path.join(modules, name));
        for (const pattern of patterns) {
            const matches = [...new Glob(pattern).scanSync({ cwd: source })];
            if (!matches.length) throw new Error(`Missing runtime asset: ${name}/${pattern}`);
            for (const relative of matches) {
                files.set(`node_modules/${name}/${relative.replaceAll('\\', '/')}`, path.join(source, relative));
            }
        }
    }
    return files;
}

export async function copyRuntime(destination: string, modules?: string) {
    await mapWithConcurrency([...runtimeFiles(modules)], MAX_CONCURRENT_FILE_OPERATIONS, async ([relative, source]) => {
        const target = path.join(destination, relative);
        await mkdir(path.dirname(target), { recursive: true });
        // Strip the UTF-8 BOM without decoding binary assets.
        const input = file(source);
        if (UTF8_BOM.equals(await input.slice(0, UTF8_BOM.length).bytes())) {
            await write(target, input.slice(UTF8_BOM.length));
        } else {
            await copyFile(source, target);
        }
    });
}
