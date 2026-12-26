import { expect, test } from 'bun:test';
import { mkdtempDisposable } from 'node:fs/promises';
import { settings } from 'longlink';
import { storage } from '../src/storage';
import { config } from './identity';

test('storage streams existing objects and tolerates repeated cleanup', async () => {
    await using root = await mkdtempDisposable('./.storage-');
    const files = storage(settings({ LONGLINK_ENV: 'testing' }), root.path);
    await files.write('report', new Uint8Array([1, 2, 3]));
    expect(await files.exists('report')).toBe(true);
    const stream = await files.open('report');
    expect(await new Response(stream).bytes()).toEqual(new Uint8Array([1, 2, 3]));
    await files.delete('report');
    await files.delete('report');
    expect(await files.exists('report')).toBe(false);
});

test('S3 checks distinguish missing objects from denied access within the Solution prefix', async () => {
    if (config.mode !== 'production') throw new Error('Expected production settings');
    using server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch(request) {
            const path = new URL(request.url).pathname;
            if (request.method === 'HEAD' && path === '/test/solutions/test/missing')
                return new Response(null, { status: 404 });
            if (path === '/test/solutions/test/report') return new Response('report');
            return new Response(null, { status: 403 });
        }
    });
    const files = storage({ ...config, env: { ...config.env, LONGLINK_STORAGE_ENDPOINT_URL: server.url.origin } });

    expect(await files.exists('missing')).toBe(false);
    await expect(files.exists('private')).rejects.toThrow('403');
    expect(await files.exists('report')).toBe(true);
    const stream = await files.open('report');
    expect(await new Response(stream).text()).toBe('report');
});
