import { resolve } from 'node:path';

import { runtimeFiles } from '@web/scripts/editor/runtime';
import { getResourcePaths } from '@web/scripts/editor/workbench/resources';
import { workers } from '@web/scripts/editor/workbench/targets';
import { missing, pages } from '@web/scripts/pages';

import site from '@/site/index.html';
import { sitePaths } from '@/site/paths';

const source = resolve(import.meta.dir, 'src');
const documents = await pages();
const siteRoutes: Record<string, typeof site> = { '/': site };
for (const path of sitePaths) {
    const route = path.replace('{organization}', ':organization');
    siteRoutes[route] = site;
    siteRoutes[`${route}/`] = site;
}

export function editorRoutes() {
    const routes: Bun.Serve.Routes<undefined, string> = { '/editor/workspace.html': site };
    for (const [path, file] of runtimeFiles()) routes[`/editor/${path}`] = Bun.file(file);
    for (const path of getResourcePaths(source)) routes[`/editor/out/${path}`] = Bun.file(resolve(source, path));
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
    return routes;
}

export default {
    hostname: '127.0.0.1',
    port: 5173,
    development: true,
    routes: {
        ...siteRoutes,
        ...(import.meta.main ? editorRoutes() : {}),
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
    fetch(request: Request) {
        const page = documents.get(new URL(request.url).pathname.replace(/\/$/, ''));
        return new Response(page ?? missing, {
            status: page ? 200 : 404,
            headers: { 'Content-Type': 'text/html; charset=utf-8' }
        });
    }
} satisfies Bun.Serve.Options<undefined, string>;
