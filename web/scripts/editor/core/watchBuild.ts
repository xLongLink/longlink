/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { statSync, watch } from 'node:fs';
import path from 'node:path';

export async function watchBuild(
    directory: string,
    build: (changes: string[]) => void | Promise<unknown>,
    accepts: (file: string, root: string) => boolean = () => true,
    additionalPaths: readonly string[] = []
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
        for (const target of new Set([directory, ...additionalPaths].map((file) => path.resolve(file)))) {
            const single = !statSync(target).isDirectory();
            const root = single ? path.dirname(target) : target;
            watch(root, { recursive: !single, signal: controller.signal }, (_, name) => {
                if (!name || name.endsWith('.tsbuildinfo')) {
                    return;
                }
                const parts = name.split(path.sep);
                if (parts.includes('node_modules') || parts.includes('.git')) {
                    return;
                }
                const file = path.join(root, name);
                if (
                    (!single || file === target) &&
                    accepts(file, root) &&
                    !statSync(file, { throwIfNoEntry: false })?.isDirectory()
                ) {
                    pending.add(file);
                    if (!running) {
                        schedule();
                    }
                }
            }).on('error', reject);
        }
        void run();
        await promise;
    } finally {
        clearTimeout(timer);
        controller.abort();
    }
}
