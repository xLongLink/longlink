import { resolve } from 'node:path';

import { workers } from '@web/scripts/editor/workbench/targets';
import { missing, pages } from '@web/scripts/pages';

import site from '@/site/index.html';
import { sitePaths } from '@/site/paths';

const source = resolve(import.meta.dir, 'src');
const documents = await pages();
const routes: Bun.Serve.Routes<undefined, string> = { '/': site, '/editor/workspace.html': site };
for (const path of sitePaths) {
    const route = path.replace('{organization}', ':organization');
    routes[route] = site;
    routes[`${route}/`] = site;
}

// Bun's file loader serves raw worker sources without resolving their imports.
for (const entry of workers) {
    routes[`/editor/out/${entry}.js`] = async () => {
        const { outputs } = await Bun.build({
            entrypoints: [resolve(source, `${entry}.ts`)],
            target: 'browser',
            external: ['*.css', 'module']
        });
        return new Response(outputs[0], { headers: { 'Cache-Control': 'no-store' } });
    };
}

async function editorFiles() {
    const [{ runtimeFiles }, { getResourcePaths }] = await Promise.all([
        import('@web/scripts/editor/runtime'),
        import('@web/scripts/editor/workbench/resources')
    ]);
    const files = runtimeFiles();
    for (const path of getResourcePaths(source)) files.set(`out/${path}`, resolve(source, path));
    return files;
}

let assets: Promise<Map<string, string>> | undefined;

export default {
    hostname: '127.0.0.1',
    port: 5173,
    development: true,
    routes: {
        ...routes,
        '/site.css': Bun.file('public/site.css'),
        '/install.sh': Bun.file('../ide/install.sh'),
        '/favicon.svg': Bun.file('public/favicon.svg'),
        '/sample/index.html': Bun.file('public/sample/index.html'),
        '/index.html': (request: Request) => {
            const url = new URL(request.url);
            url.pathname = '/';
            return Response.redirect(url, 308);
        }
    },
    async fetch(request: Request) {
        const { pathname } = new URL(request.url);
        if (pathname.startsWith('/editor/')) {
            assets ??= editorFiles();
            const file = (await assets).get(pathname.slice('/editor/'.length));
            if (file) return new Response(Bun.file(file));
        }
        const page = documents.get(pathname.replace(/\/$/, ''));
        return new Response(page ?? missing, {
            status: page ? 200 : 404,
            headers: { 'Content-Type': 'text/html; charset=utf-8' }
        });
    }
} satisfies Bun.Serve.Options<undefined, string>;
