import { cp, rm } from 'node:fs/promises';
import path from 'node:path';

import assetPlugin from '@web/scripts/assets';
import mdx from '@web/scripts/mdx';
import { publish } from '@web/scripts/publish';
import tailwind from 'bun-plugin-tailwind';
import { prerender } from 'react-dom/static';
import { createStaticHandler, createStaticRouter, type RouteObject, StaticRouterProvider } from 'react-router';

import { appearanceBootstrap, marketingPath } from '@/lib/appearance';
import { siteUrl } from '@/site';

const directory = 'build/api';
const assets = '/assets';
await rm(directory, { recursive: true, force: true });
await cp('public', directory, { recursive: true });
const { outputs } = await Bun.build({
    entrypoints: ['src/platform/main.tsx'],
    outdir: directory + assets,
    plugins: [assetPlugin, mdx, tailwind],
    naming: '[name]-[hash].[ext]',
    minify: true,
    splitting: true,
    define: {
        'import.meta.env.DEV': 'false',
        'import.meta.env.VERSION': JSON.stringify(process.env.VERSION ?? 'v0.0.0'),
        'import.meta.env.SITE_URL': JSON.stringify(siteUrl)
    }
});
const script = outputs.find((file) => file.kind === 'entry-point' && file.path.endsWith('.js'));
if (!script) throw new Error('Missing browser entry');
const entry = `${assets}/${path.basename(script.path)}`;
const styles = outputs.filter((file) => file.path.endsWith('.css'));

async function document(file: string, pathname = '', children?: React.ReactNode) {
    const { prelude } = await prerender(
        <html lang="en" data-theme={marketingPath.test(pathname) ? 'dark' : undefined}>
            <head>
                <meta charSet="utf-8" />
                <meta name="viewport" content="width=device-width, initial-scale=1" />
                <script data-platform>{appearanceBootstrap}</script>
                {children === undefined && <title>LongLink</title>}
                <link rel="icon" href="/favicon.ico" />
                <link rel="icon" href="/favicon.svg" type="image/svg+xml" sizes="any" />
                {styles.map((style) => (
                    <link key={style.path} rel="stylesheet" href={`${assets}/${path.basename(style.path)}`} />
                ))}
                <script
                    defer
                    src="https://cloud.umami.is/script.js"
                    data-website-id="eff115b8-10d7-4507-abf5-6b3de55eab3f"
                />
                <script type="module" src={entry} />
            </head>
            <body>
                <div id="root">{children}</div>
            </body>
        </html>
    );
    await Bun.write(`${directory}/${file}`, new Response(prelude));
}

await document('index.html');
await prerenderPlatform();

function pageFile(page: string) {
    if (page === '/') return '__root.html';
    if (page === '/404') return '404.html';
    return `${page.slice(1)}/index.html`;
}

function* pages(routes: RouteObject[]): Generator<RouteObject> {
    for (const route of routes) {
        if (route.children) yield* pages(route.children);
        else if (route.handle !== 'not-found') yield route;
    }
}

async function prerenderPlatform() {
    Bun.plugin(mdx);
    const { default: routes } = await import('@/platform/routes');
    const handler = createStaticHandler(routes);
    const urls = [];
    const patterns = [];
    for (const route of pages(routes)) {
        const page = `/${route.path ?? ''}`;
        if (route.handle !== 'sitemap' && route.handle !== 'prerender') {
            if (!route.path) continue;
            const pattern = page.replaceAll(/:(?<param>[^/]+)/gu, '{$<param>}');
            if (pattern.endsWith('/*')) patterns.push(pattern.slice(0, -2));
            patterns.push(pattern.replaceAll('*', '{path:path}'));
            continue;
        }
        const url = new URL(path.posix.join(page, '/'), siteUrl);
        if (route.handle === 'sitemap') urls.push(`    <url><loc>${url.href}</loc></url>`);
        const context = await handler.query(new Request(url));
        if (context instanceof Response || context.errors) throw new Error(`Cannot render ${page}`, { cause: context });
        const router = createStaticRouter(handler.dataRoutes, context);
        await document(
            pageFile(page),
            url.pathname,
            <StaticRouterProvider router={router} context={context} hydrate={false} />
        );
    }
    await Bun.write(`${directory}/spa.json`, JSON.stringify(patterns));
    await Bun.write(
        `${directory}/sitemap.xml`,
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`
    );
    await Bun.write(
        `${directory}/robots.txt`,
        `User-agent: *\nAllow: /\n\nSitemap: ${new URL('/sitemap.xml', siteUrl).href}\n`
    );
    await cp('editor/dist', `${directory}/editor`, { recursive: true });
    await publish(directory, '../api/src/.static/web');
}
