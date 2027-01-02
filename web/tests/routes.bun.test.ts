import { afterAll, expect, test } from 'bun:test';

import config from '@web/server';

const server = Bun.serve<undefined, string>({ ...config, port: 0 });
afterAll(() => server.stop(true));

test.each([
    '/',
    '/editor/',
    '/editor/workspace.html',
    '/login/',
    '/admin/users',
    '/auth/register/',
    '/user/settings',
    '/orgs/acme/settings/'
])('serves the site at %s', async (path) => {
    const response = await fetch(new URL(path, server.url), { redirect: 'error' });

    expect(response.status).toBe(200);
    expect(await response.text()).toContain('id="root"');
});

test.each([
    '/404.html',
    '/editor/out/missing.js',
    '/auth/unknown',
    '/admin/unknown/',
    '/user/settings/extra',
    '/orgs/acme/other',
    '/orgs/a/b/settings',
    '/api/unknown'
])('returns the missing page at %s', async (path) => {
    const response = await fetch(new URL(path, server.url));

    expect(response.status).toBe(404);
    expect(await response.text()).toContain('<h1>Page not found</h1>');
});

test('serves the editor runtime binary', async () => {
    const response = await fetch(new URL('/editor/node_modules/vscode-oniguruma/release/onig.wasm', server.url));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/wasm');
    expect((await response.bytes()).slice(0, 4)).toEqual(new Uint8Array([0, 97, 115, 109]));
});

test('redirects index.html to the root with the original query', async () => {
    const response = await fetch(new URL('/index.html?organization=acme', server.url), { redirect: 'manual' });

    expect(response.status).toBe(308);
    expect(response.headers.get('location')).toBe(new URL('/?organization=acme', server.url).href);
});
