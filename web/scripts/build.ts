import { copyFile, cp, rm } from 'node:fs/promises';
import path from 'node:path';

import { copyRuntime } from '@web/scripts/editor/runtime';
import { bundleToOutput } from '@web/scripts/editor/workbench/bundle';
import { missing, pages } from '@web/scripts/pages';
import { publish } from '@web/scripts/publish';
import svelte from '@web/scripts/svelte';
import tailwind from 'bun-plugin-tailwind';

import { appearanceBootstrap } from '@/lib/appearance';
import { siteUrl } from '@/site/origin';
import { sitePaths } from '@/site/paths';

const directory = 'build/api';
await rm(directory, { recursive: true, force: true });
await cp('public', directory, { recursive: true });
const { outputs } = await Bun.build({
    entrypoints: ['src/main.ts'],
    outdir: `${directory}/assets`,
    plugins: [svelte, tailwind],
    naming: '[name]-[hash].[ext]',
    minify: true,
    splitting: true,
    publicPath: '/assets/'
});
const entry = outputs.find((file) => file.kind === 'entry-point' && file.path.endsWith('.js'));
if (!entry) throw new Error('Missing web entry');
const script = `<script type="module" src="/assets/${path.basename(entry.path)}"></script>`;
const styles = outputs
    .filter((file) => file.path.endsWith('.css'))
    .map((file) => `<link rel="stylesheet" href="/assets/${path.basename(file.path)}">`)
    .join('');
await Bun.write(
    `${directory}/index.html`,
    `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>LongLink</title>
<link rel="icon" href="/favicon.svg"><script>${appearanceBootstrap}</script>${styles}
${script}</head><body><div id="root"></div></body></html>`
);
await Bun.write(`${directory}/spa.json`, JSON.stringify(sitePaths));
const urls = [`<url><loc>${siteUrl}/</loc></url>`];
for (const [url, body] of await pages()) {
    await Bun.write(`${directory}${url}/index.html`, body);
    urls.push(`<url><loc>${siteUrl}${url}/</loc></url>`);
}
await Bun.write(`${directory}/404.html`, missing);
await Bun.write(
    `${directory}/sitemap.xml`,
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('\n')}</urlset>`
);
await Bun.write(`${directory}/robots.txt`, `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}/sitemap.xml\n`);
const editor = `${directory}/editor`;
await Bun.write(
    `${editor}/workspace.html`,
    `<!doctype html><html lang="en"><head><meta charset="utf-8">${script}</head><body></body></html>`
);
await Promise.all([
    bundleToOutput(`${editor}/out`),
    copyRuntime(editor),
    copyFile('../LICENSE', `${editor}/LICENSE`),
    copyFile('../ide/install.sh', `${directory}/install.sh`)
]);
await publish(directory, '../api/src/.static/web');
