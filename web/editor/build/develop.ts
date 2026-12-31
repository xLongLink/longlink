import { mkdir } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';

import { $ } from 'bun';

import { version } from '../package.json';
import { buildBrowserLibraries } from './core/browserLibraries';
import { getGitCommitDate } from './core/date';
import { getVersion } from './core/getVersion';
import { watchBuild } from './core/watchBuild';
import { runtimeFiles } from './runtime';
import { fileContentMapperPlugin } from './workbench/plugins';
import { getResourcePaths } from './workbench/resources';
import { compileBrowser } from './workbench/standalone';

const root = resolve(import.meta.dir, '..');
const source = resolve(root, 'src');
const artcraft = resolve(root, '.build/dev/out/vs/artcraft');

async function installEditors() {
    await mkdir(resolve(artcraft, '..'), { recursive: true });
    await $`bash artcraft/build/install.sh .build/dev --dev`.cwd(root);
}

async function shell() {
    const { outputs } = await Bun.build({
        entrypoints: [resolve(source, 'index.html')],
        target: 'browser',
        define: { VSWORK_DEV: 'true' }
    });
    return new Map(outputs.map((file) => [file.path.replace(/^\.\//, ''), file]));
}

async function editor() {
    const plugins = [fileContentMapperPlugin(version, getVersion(root), getGitCommitDate())];
    const bundles = await compileBrowser(source, 'out', false, false, plugins);
    const files = new Map<string, Blob>();
    for (const file of bundles.flat()) {
        const path = file.path.replaceAll('\\', '/');
        files.set(path, new Blob([file.contents], { type: Bun.file(path).type }));
    }
    return files;
}

export async function develop() {
    const runtime = runtimeFiles();
    const clients = new Set<ReadableStreamDefaultController<string>>();
    await buildBrowserLibraries();
    let app: Awaited<ReturnType<typeof shell>> | undefined;
    let bundles: Promise<Map<string, Blob>> | undefined;
    let editors: Promise<void> | undefined;
    let resources = new Set(getResourcePaths(source));

    async function fetch(request: Request, server: Bun.Server<undefined>) {
        const url = new URL(request.url);
        const { pathname } = url;
        if (pathname === '/' || pathname === '/editor') {
            url.pathname = '/editor/';
            return Response.redirect(url);
        }
        if (!pathname.startsWith('/editor/')) return new Response(null, { status: 404 });
        const path = pathname.slice('/editor/'.length) || 'index.html';
        if (path === '__updates') {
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
        let file: Blob | undefined;
        if (path === 'out/nls.messages.js') {
            return new Response('export {};', { headers: { 'Content-Type': 'text/javascript' } });
        }
        if (path.startsWith('out/vs/artcraft/')) {
            const target = resolve(root, '.build/dev', path);
            if (!target.startsWith(artcraft + sep)) return new Response(null, { status: 404 });
            await (editors ??= installEditors().catch((error) => {
                editors = undefined;
                throw error;
            }));
            file = Bun.file(target);
        } else if (runtime.has(path)) {
            file = Bun.file(runtime.get(path)!);
        } else if (path.startsWith('out/') && resources.has(path.slice(4))) {
            file = Bun.file(resolve(source, path.slice(4)));
        } else if (path.startsWith('out/')) {
            file = (
                await (bundles ??= editor().catch((error) => {
                    bundles = undefined;
                    throw error;
                }))
            ).get(path);
        } else {
            app ??= await shell();
            file = app.get(path === 'connections.html' ? 'index.html' : path);
        }
        return file
            ? new Response(file, { headers: { 'Cache-Control': 'no-store' } })
            : new Response(null, { status: 404 });
    }
    void watchBuild(source, async (changes) => {
        if (!changes.length) return;
        const files = changes.map((file) => relative(source, file).replaceAll('\\', '/'));
        const workbenchChanged = files.some((file) => file.startsWith('vs/'));
        const shellChanged = files.some((file) => !file.startsWith('vs/'));
        const [nextApp, nextBundles] = await Promise.all([
            shellChanged ? shell() : undefined,
            workbenchChanged && (bundles || clients.size) ? editor() : undefined
        ]);
        if (nextApp) app = nextApp;
        if (nextBundles) bundles = Promise.resolve(nextBundles);
        resources = new Set(getResourcePaths(source));
        const event = files.every((file) => file.endsWith('.css')) ? 'css' : 'reload';
        for (const client of clients) client.enqueue(`data: ${event}\n\n`);
        console.log(`[${event}] ${files.join(', ')}`);
    }).catch(console.error);
    return fetch;
}
