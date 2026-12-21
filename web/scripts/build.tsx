import mdx from './mdx';
import path from 'node:path';
import assetPlugin from './assets';
import { siteUrl } from '../src/site';
import { branding } from './branding';
import { cp, rm } from 'node:fs/promises';
import tailwind from 'bun-plugin-tailwind';
import { prerender } from 'react-dom/static';
import { publish, publishSolution } from './publish';
import { appearanceBootstrap, marketingPath } from '../src/lib/appearance';
import { createStaticHandler, createStaticRouter, StaticRouterProvider, type RouteObject } from 'react-router';

const [target, destination = 'all'] = Bun.argv.slice(2);
if (target !== 'api' && target !== 'sdk') throw new Error('Expected api or sdk');
const sdk = target === 'sdk';
if (!['all', 'shared', 'bun'].includes(destination)) throw new Error('Expected all, shared or bun');
const output = `build/${target}`;
const directory = sdk ? `${output}/web` : output;
const assets = sdk ? '/_longlink/assets' : '/assets';
await rm(output, { recursive: true, force: true });
await cp('public', directory, { recursive: true, filter: (file) => !sdk || file !== 'public/llms.txt' });
for (const [name, file] of Object.entries(branding)) {
    await Bun.write(`${directory}/${name}`, file);
}
const { outputs } = await Bun.build({
    entrypoints: [`src/${sdk ? 'solution' : 'platform'}/main.tsx`],
    outdir: directory + assets,
    plugins: [assetPlugin, mdx, tailwind],
    naming: '[name]-[hash].[ext]',
    minify: true,
    splitting: true,
    define: {
        'import.meta.env.PROD': 'true',
        'import.meta.env.DEV': 'false',
        'import.meta.env.VERSION': JSON.stringify(process.env.VERSION ?? 'v0.0.0'),
        'import.meta.env.VITE_SITE_URL': JSON.stringify(siteUrl)
    }
});
const script = outputs.find((file) => file.kind === 'entry-point' && file.path.endsWith('.js'));
if (!script) throw new Error('Missing browser entry');
const entry = `${assets}/${path.basename(script.path)}`;
const styles = outputs.filter((file) => file.path.endsWith('.css'));

async function document(file: string, pathname = '', children?: React.ReactNode) {
    const { prelude } = await prerender(
        <html lang="en" data-theme={!sdk && marketingPath.test(pathname) ? 'dark' : undefined}>
            <head>
                <meta charSet="utf-8" />
                <meta name="viewport" content="width=device-width, initial-scale=1" />
                <script data-platform={!sdk || undefined}>{appearanceBootstrap}</script>
                {sdk && <meta name="robots" content="noindex, nofollow" />}
                {children === undefined && <title>LongLink</title>}
                <link rel="icon" href="/favicon.ico" />
                <link rel="icon" href="/favicon.svg?v=2" type="image/svg+xml" sizes="any" />
                {styles.map((style) => (
                    <link key={style.path} rel="stylesheet" href={`${assets}/${path.basename(style.path)}`} />
                ))}
                {!sdk && (
                    <script
                        defer
                        src="https://cloud.umami.is/script.js"
                        data-website-id="eff115b8-10d7-4507-abf5-6b3de55eab3f"
                    />
                )}
                <script type="module" src={entry} />
            </head>
            <body>
                <div id="root">{children}</div>
            </body>
        </html>
    );
    await Bun.write(`${directory}/${file}`, new Response(prelude));
}

function pagePath(page: string) {
    return page === '/' ? '/' : `${page}/`;
}

function pageFile(page: string) {
    if (page === '/') return '__root.html';
    if (page === '/404') return '404.html';
    return `${page.slice(1)}/index.html`;
}

await document('index.html');
if (sdk) {
    const { declarations } = await import('./declarations');
    await Bun.$`bun run build:views ${directory}/views`;
    const shared = '../sdk/shared/dist';
    await cp('../sdk/shared/jsx', `${output}/jsx`, { recursive: true });
    await Bun.write(`${output}/jsx/frontend.d.ts`, await declarations());
    await publish(output, shared);
    if (destination === 'all' || destination === 'bun') await publishSolution(shared, '../sdk/bun/dist');
    if (destination === 'all') await publishSolution(shared, '../sdk/python/longlink/.static');
} else {
    await import('./preload');
    const { default: routes } = await import('../src/platform/routes');
    const { legalPaths, documentationPaths } = await import('../src/platform/publications');
    const pages = ['/', '/login', '/pricing', '/solutions', '/explore', ...legalPaths, ...documentationPaths];
    const handler = createStaticHandler(routes);
    for (const page of [...pages, '/404']) {
        const pathname = pagePath(page);
        const context = await handler.query(new Request(new URL(pathname, siteUrl)));
        if (context instanceof Response || context.errors) throw new Error(`Cannot render ${page}`, { cause: context });
        const router = createStaticRouter(handler.dataRoutes, context);
        await document(
            pageFile(page),
            pathname,
            <StaticRouterProvider router={router} context={context} hydrate={false} />
        );
    }
    function spa(route: RouteObject): string[] {
        if (route.children) return route.children.flatMap(spa);
        if (route.path === undefined || route.path === '' || route.handle === 'not-found') return [];
        const pattern = `/${route.path}`;
        if (pages.includes(pattern)) return [];
        return (pattern.endsWith('/*') ? [pattern.slice(0, -2), pattern] : [pattern]).map((url) =>
            url.replaceAll(/:(?<param>[^/]+)/gu, '{$<param>}').replaceAll('*', '{path:path}')
        );
    }
    await Bun.write(`${directory}/spa.json`, JSON.stringify(routes.flatMap((route) => spa(route))));
    const urls = pages
        .filter((page) => page !== '/login')
        .map((page) => `    <url><loc>${new URL(pagePath(page), siteUrl).href}</loc></url>`)
        .join('\n');
    await Bun.write(
        `${directory}/sitemap-pages.xml`,
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
    );
    await Bun.write(
        `${directory}/robots.txt`,
        `User-agent: *\nAllow: /\n\nSitemap: ${new URL('/sitemap.xml', siteUrl).href}\n`
    );
    await publish(directory, '../api/src/.static/web');
}
