/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'node:path';
import { parseArgs } from 'node:util';

import { copyCodicons } from '../../../build/core/codicons.ts';

const root = path.resolve(import.meta.dirname, '../../../..');
const entry = path.join(root, 'fixtures.js');
const {
    values: { mermaid, port }
} = parseArgs({ options: { mermaid: { type: 'boolean' }, port: { type: 'string' } } });
copyCodicons(path.join(root, 'web'));
const directory = mermaid ? 'web/extensions/markdown-language-features/mermaid-src' : 'web/tests/workbench';
const files = Array.from(new Bun.Glob(`${directory}/**/*.fixture.ts`).scanSync(root), (file) =>
    JSON.stringify(`./${file.replaceAll('\\', '/')}`)
).sort();
const imports = files.map((file, i) => `import * as f${i} from ${file};`);
const fixtures = files.map((file, i) => `${file}: f${i}`);
const bundle = await Bun.build({
    root,
    entrypoints: [entry],
    files: {
        [entry]: `
			import { ExplorerApp } from '@vscode/component-explorer/viewer';
			${imports.join('\n')}
			new ExplorerApp(document.getElementById('root'), { loadFixtures: async () => ({${fixtures.join(',')}}) });
		`
    },
    target: 'browser',
    external: ['module'],
    loader: { '.ttf': 'file', '.svg': 'file' },
    plugins: [
        {
            name: 'fixture-resources',
            setup(build) {
                build.onResolve({ filter: /^(@vscode\/component-explorer(\/viewer)?|zod)$/ }, ({ path }) => ({
                    path: import.meta.resolveSync(path)
                }));
                build.onLoad({ filter: /\/theme-[^/]+\/themes\/.*\.json$/ }, async ({ path }) => ({
                    contents: await Bun.file(path).text(),
                    loader: 'text'
                }));
            }
        }
    ]
});

const assets = new Map<string, Blob>();
for (const file of bundle.outputs) {
    const name = `/${path.basename(file.path)}`;
    if (name.endsWith('.css')) {
        const css = (await file.text()).replace(/^\/\* (?:\.\.\/)*(web\/.*?\.css) \*\/$/gm, '/* @css-source: $1 */');
        assets.set(name, new Blob([css], { type: 'text/css' }));
    } else {
        assets.set(name, file);
    }
}
const wasm = 'node_modules/vscode-oniguruma/release/onig.wasm';
assets.set(`/${wasm}`, Bun.file(path.join(root, 'web', wasm)));
const media = new Bun.Glob('web/src/vs/workbench/services/{language,themes}/media/**/*');
for (const file of media.scanSync(root)) {
    const resource = Bun.file(path.join(root, file));
    const url = encodeURI(`/${file.replaceAll('\\', '/')}`);
    assets.set(url, resource);
}
const html = `<!doctype html><meta charset="utf-8">
    ${assets.has('/fixtures.css') ? '<link rel="stylesheet" href="/fixtures.css">' : ''}
	<style>html,body,#root{height:100%;width:100%;margin:0;padding:0}</style>
	<div id="root"></div><script type="module" src="/fixtures.js"></script>`;
const server = Bun.serve({
    hostname: '127.0.0.1',
    port: Number(port ?? 0),
    fetch(request) {
        const { pathname } = new URL(request.url);
        if (pathname === '/___explorer' || pathname === '/___explorer.html') {
            return new Response(html, { headers: { 'Content-Type': 'text/html' } });
        }
        const asset = assets.get(pathname);
        return asset ? new Response(asset) : new Response(null, { status: 404 });
    }
});
console.log(`http://localhost:${server.port}/`);
