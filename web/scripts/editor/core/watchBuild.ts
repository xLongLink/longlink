/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { watch } from 'node:fs';
import path from 'node:path';

export async function watchBuild(
    directories: readonly string[],
    build: (changes: string[]) => Promise<void>
): Promise<void> {
    const pending = new Set<string>();
    let running = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function run() {
        running = true;
        const changes = [...pending];
        pending.clear();
        try {
            await build(changes);
        } catch (error) {
            console.error(error);
        } finally {
            running = false;
            if (pending.size) {
                schedule();
            }
        }
    }

    function schedule() {
        clearTimeout(timer);
        timer = setTimeout(() => {
            run().catch(reject);
        }, 200);
    }

    const { promise, reject } = Promise.withResolvers<void>();
    const controller = new AbortController();
    try {
        for (const root of directories) {
            watch(root, { recursive: true, signal: controller.signal }, (_, name) => {
                if (!name || name.endsWith('.tsbuildinfo')) return;
                pending.add(path.relative(process.cwd(), path.join(root, name)));
                if (!running) schedule();
            }).on('error', reject);
        }
        await promise;
    } finally {
        clearTimeout(timer);
        controller.abort();
    }
}
