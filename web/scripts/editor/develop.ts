import { resolve } from 'node:path';

import { getGitCommitDate } from '@web/scripts/editor/core/date';
import { watchBuild } from '@web/scripts/editor/core/watchBuild';
import { runtimeFiles } from '@web/scripts/editor/runtime';
import { getResourcePaths } from '@web/scripts/editor/workbench/resources';
import { compileBrowser } from '@web/scripts/editor/workbench/standalone';

const source = resolve(import.meta.dir, '../../src');

// Workers and keyboard layouts load by fixed URL, outside Bun's HTML dependency graph.
async function editor() {
    const bundles = await compileBrowser(source, 'out', false, false, getGitCommitDate());
    const files = new Map<string, Blob>();
    for (const file of bundles.flat()) {
        const path = file.path.replaceAll('\\', '/');
        files.set(path, new Blob([file.contents], { type: Bun.file(path).type }));
    }
    return files;
}

export function develop() {
    const clients = new Set<ReadableStreamDefaultController<string>>();
    let bundles: Promise<Map<string, Blob>> | undefined;
    let resources = new Set(getResourcePaths(source));

    function updates(request: Request, server: Bun.Server<undefined>) {
        server.timeout(request, 0);
        let client: ReadableStreamDefaultController<string>;
        const stream = new ReadableStream<string>({
            start(controller) {
                client = controller;
                clients.add(controller);
                controller.enqueue(': connected\n\n');
            },
            cancel() {
                clients.delete(client);
            }
        });
        return new Response(stream, {
            headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' }
        });
    }

    async function output(request: Request) {
        const path = new URL(request.url).pathname.slice('/editor/out/'.length);
        if (resources.has(path)) return new Response(Bun.file(resolve(source, path)), {
            headers: { 'Cache-Control': 'no-store' }
        });
        bundles ??= editor().catch((error) => {
            bundles = undefined;
            throw error;
        });
        const file = (await bundles).get(`out/${path}`);
        return file
            ? new Response(file, { headers: { 'Cache-Control': 'no-store' } })
            : new Response(null, { status: 404 });
    }

    void watchBuild([resolve(source, 'vs'), resolve(source, 'ui')], async (files) => {
        if (bundles) bundles = Promise.resolve(await editor());
        resources = new Set(getResourcePaths(source));
        const event = files.every((file) => file.endsWith('.css')) ? 'css' : 'reload';
        for (const client of clients) client.enqueue(`data: ${event}\n\n`);
        console.log(`[${event}] ${files.join(', ')}`);
    }).catch(console.error);
    const dependencies = Object.fromEntries(
        [...runtimeFiles()].map(([path, file]) => [`/editor/${path}`, Bun.file(file)])
    );
    return { ...dependencies, '/editor/__updates': updates, '/editor/out/*': output };
}
