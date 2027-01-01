import { cp, rm } from 'node:fs/promises';
import path from 'node:path';

import { missing, pages } from '@web/scripts/pages';
import { publish } from '@web/scripts/publish';
import tailwind from 'bun-plugin-tailwind';

import { appearanceBootstrap } from '@/lib/appearance';
import { adminPages } from '@/platform/admin';
import { siteUrl } from '@/site';

const directory = 'build/api';
await rm(directory, { recursive: true, force: true });
await cp('public', directory, { recursive: true });
const { outputs } = await Bun.build({
    entrypoints: ['src/platform/main.ts'],
    outdir: `${directory}/assets`,
    plugins: [tailwind],
    naming: '[name]-[hash].[ext]',
    minify: true,
    splitting: true,
    publicPath: '/assets/'
});
const entry = outputs.find((file) => file.kind === 'entry-point' && file.path.endsWith('.js'));
if (!entry) throw new Error('Missing platform entry');
const styles = outputs
    .filter((file) => file.path.endsWith('.css'))
    .map((file) => `<link rel="stylesheet" href="/assets/${path.basename(file.path)}">`)
    .join('');
await Bun.write(
    `${directory}/index.html`,
    `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>LongLink</title>
<link rel="icon" href="/favicon.svg"><script>${appearanceBootstrap}</script>${styles}
<script type="module" src="/assets/${path.basename(entry.path)}"></script></head><body><div id="root"></div></body></html>`
);
const settings = [
    '/orgs/{organization}/settings',
    '/user/organizations',
    '/user/settings',
    ...adminPages.map((page) => `/admin/${page.path}`)
];
const routes = [
    '/login',
    '/mcp/authorize',
    '/auth/register',
    '/auth/verify-email',
    '/auth/forgot-password',
    '/auth/reset-password',
    ...settings,
    '/editor',
    ...settings.map((path) => '/editor' + path)
];
await Bun.write(`${directory}/spa.json`, JSON.stringify(routes));
const urls = [];
for (const [url, body] of await pages()) {
    await Bun.write(`${directory}${url ? url + '/index.html' : '/__root.html'}`, body);
    urls.push(`<url><loc>${siteUrl}${url}/</loc></url>`);
}
await Bun.write(`${directory}/404.html`, missing);
await Bun.write(
    `${directory}/sitemap.xml`,
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('\n')}</urlset>`
);
await Bun.write(`${directory}/robots.txt`, `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}/sitemap.xml\n`);
await cp('editor/dist', `${directory}/editor`, { recursive: true });
await publish(directory, '../api/src/.static/web');
