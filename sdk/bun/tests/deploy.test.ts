import { expect, test } from 'bun:test';

const id = crypto.randomUUID();
const revision = crypto.randomUUID();
const image = `ghcr.io/team/orders@sha256:${'a'.repeat(64)}`;
const metadata = {
    image,
    permissions: { endpoints: [] },
    environments: [{ name: 'API_KEY', required: true, description: null }]
};
const update = ['--solution', id];
const create = ['--organization', id, '--image', 'ghcr.io/team/orders:v1', '--name', 'Orders'];

async function login(request: Request) {
    const body: unknown = await request.json();
    expect(body).toEqual({ email: 'user@example.com', password: 'local-password' });
    return new Response(null, {
        status: 204,
        headers: { 'set-cookie': 'longlink_auth=session-value; Path=/; HttpOnly' }
    });
}

function platform() {
    const changes: unknown[] = [];
    const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        async fetch(request) {
            const { origin, pathname } = new URL(request.url);
            if (request.headers.get('origin') !== origin) return new Response(null, { status: 403 });
            if (pathname === '/api/v1/auth/password/login') return await login(request);
            if (request.headers.get('cookie') !== 'longlink_auth=session-value')
                return new Response(null, { status: 401 });
            if (request.method === 'POST') {
                const body: unknown = await request.json();
                changes.push({ pathname, body });
                return new Response(null, { status: 204 });
            }
            if (pathname === `/api/v1/organizations/${id}/image`) return Response.json(metadata);
            return Response.json({
                metadata,
                revision_id: revision,
                current_image: 'previous',
                configured_envs: ['API_KEY']
            });
        }
    });
    return { server, changes };
}

async function cli(origin: string, args: string[]) {
    const child = Bun.spawn(
        [process.execPath, 'bin/longlink.ts', 'deploy', '--platform', origin, '--email', 'user@example.com', ...args],
        {
            env: { ...Bun.env, API_KEY: 'secret-value' },
            stdin: new Blob(['local-password\n']),
            stdout: 'pipe',
            stderr: 'pipe'
        }
    );
    const [code, stdout, stderr] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
        new Response(child.stderr).text()
    ]);
    expect(stdout + stderr).not.toMatch(/secret-value|local-password|session-value/u);
    return { code, stdout, stderr };
}

test('updates preserve existing secrets and submit the inspected revision and image', async () => {
    const { server, changes } = platform();
    try {
        const preview = await cli(server.url.origin, [...update, '--dry-run']);
        expect(preview.code).toBe(0);
        expect(changes).toEqual([]);

        const result = await cli(server.url.origin, update);

        expect(result.code).toBe(0);
        expect(changes).toEqual([
            {
                pathname: `/api/v1/solutions/${id}/update`,
                body: { expected_revision_id: revision, expected_image: image, envs: {} }
            }
        ]);
    } finally {
        await server.stop(true);
    }
});

test('creation requires explicit environment values and pins the inspected digest', async () => {
    const { server, changes } = platform();
    try {
        const missing = await cli(server.url.origin, create);
        expect(missing.code).toBe(1);
        expect(missing.stderr).toContain('API_KEY');
        expect(changes).toEqual([]);

        const result = await cli(server.url.origin, [...create, '--env', 'API_KEY']);

        expect(result.code).toBe(0);
        expect(changes).toEqual([
            {
                pathname: `/api/v1/organizations/${id}/solutions`,
                body: { name: 'Orders', image, envs: { API_KEY: 'secret-value' } }
            }
        ]);
    } finally {
        await server.stop(true);
    }
});
