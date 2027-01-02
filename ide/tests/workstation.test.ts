import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

test('development pairs once, reuses the credential and isolates temporary workspace selections', async () => {
    const home = mkdtempSync(join(import.meta.dir, 'fixture-'));
    const first = join(home, 'first project');
    const second = join(home, 'second');
    mkdirSync(first);
    mkdirSync(second);
    const preload = join(home, 'tunnel.js');
    writeFileSync(preload, `
        import { mock } from 'bun:test';
        mock.module('@opentunnel/client', () => ({
            create: () => ({ tunnel: { connect: async ({ profile, routes }) => ({
                urls: Object.fromEntries(Object.keys(routes).map(key => [key, 'https://' + profile + '.example.org'])),
                closed: new Promise(() => {}),
                status: () => ({ state: 'connected' })
            }) } })
        }));
    `);
    const calls: string[] = [];
    const api = Bun.serve({
        hostname: '127.0.0.1', port: 0,
        async fetch(request) {
            const path = new URL(request.url).pathname;
            if (path === '/api/v1/readyz') return new Response(null);
            if (path === '/api/v1/workstations/pair') {
                calls.push('pair');
                return Response.json({ email: 'owner@example.org', token: 'development' });
            }
            if (path === '/api/v1/workstations/heartbeat') {
                calls.push(request.headers.get('authorization') ?? '');
                calls.push(await request.text());
                return new Response(null, { status: 204 });
            }
            return new Response(null, { status: 404 });
        }
    });
    async function run(workspace?: string) {
        const child = Bun.spawn([process.execPath, '--preload', preload, join(import.meta.dir, '../src/server.ts'), '--dev-workstation'], {
            env: { HOME: home, PATH: home, WORKSPACE: workspace, LONGLINK_API_URL: api.url.origin },
            stdin: 'pipe', stdout: 'pipe', stderr: 'inherit', timeout: 3000
        });
        try {
            let output = '';
            for await (const chunk of child.stdout) {
                output += Buffer.from(chunk).toString();
                if (output.trimEnd().endsWith('Paste your code:')) child.stdin.write('code\n');
                if (output.trimEnd().endsWith('[y/N]')) child.stdin.write('y\n');
                await child.stdin.flush();
                if (output.includes('Workstation online')) return;
            }
            throw new Error(output);
        } finally {
            child.kill();
            await child.exited;
        }
    }
    try {
        await run(first);
        await run(second);
        await run();
        expect(calls).toEqual([
            'pair', 'Bearer development', expect.stringContaining('first project'),
            'Bearer development', expect.stringContaining('second'),
            'Bearer development', expect.stringContaining('first project')
        ]);
        expect(calls[2]).toContain('https://longlink-dev.example.org');
    } finally {
        await api.stop(true);
        rmSync(home, { recursive: true, force: true });
    }
});
