import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { config, profile, signed, subject } from './identity';
import { Elysia, t } from 'elysia';
import { connect, frontend, longlink, permissions, settings } from 'longlink';
import { storage } from '../src/storage';
import { Value } from '@sinclair/typebox/value';
import { manifestSchema } from '../src/views';
import { schema, projects } from '@/models';

const root = await mkdtemp('./.runtime-');
const connection = await connect(config);
const views = `${root}/src/views`;
const itemPath = '/api/items/42';

beforeAll(async () => {
    await mkdir(views, { recursive: true });
    await Bun.write(
        `${root}/solution.json`,
        JSON.stringify({ views: [{ id: 'projects', title: 'Projects', page: 'views/projects.html' }] })
    );
    await Bun.write(`${views}/projects.html`, 'Projects');
    await Bun.write(`${views}/private.html`, 'Private');
});

afterAll(async () => {
    await connection.close();
    await rm(root, { recursive: true });
});

async function application() {
    const app = longlink(config, connection.database, await frontend(root));
    app.get('/api/me', ({ user }) => user?.id ?? 'guest', { response: t.String() });
    const items = new Elysia().state('writes', 0).post(
        '/api/items/:id',
        ({ params, store }) => {
            store.writes += 1;
            return params.id;
        },
        { params: t.Object({ id: t.Integer() }), response: t.Number() }
    );
    return app.use(items);
}

const auditPath = '/api/audit';
const editor = crypto.randomUUID();

async function auditedApp() {
    const session = await connect(settings({ LONGLINK_ENV: 'testing' }), schema);
    await session.migrate('template/migrations');
    const app = longlink(config, session.database, await frontend(root));
    return { app, ...session };
}

test('overlapping requests attribute each insert to its own signed user', async () => {
    const { app, database, close } = await auditedApp();
    const both = Promise.withResolvers<number>();
    let pending = 2;
    app.post(
        auditPath,
        async ({ user }) => {
            if (!user) throw new Error('Expected user');
            pending -= 1;
            if (pending === 0) both.resolve(pending);
            await both.promise;
            await database.insert(projects).values({ name: user.id });
            return true;
        },
        { response: t.Boolean() }
    );
    try {
        await Promise.all(
            [subject, editor].map(async (id) => {
                const request = await signed(auditPath, permissions(app).digest, {
                    endpoints: [0],
                    method: 'POST',
                    id
                });
                const response = await app.handle(request);
                expect(response.status).toBe(200);
            })
        );

        const rows = await database.query.projects.findMany({ with: { creator: true, editor: true } });
        expect(rows).toHaveLength(2);
        for (const row of rows) expect([row.creator?.id, row.editor?.id]).toEqual([row.name, row.name]);
    } finally {
        await close();
    }
}, 15_000);

async function editProject() {
    const session = await auditedApp();
    const { app, database } = session;
    app.get(auditPath, () => true, { response: t.Boolean() });
    app.post(
        auditPath,
        async () => {
            await database.insert(projects).values({ name: 'First' });
            return true;
        },
        { response: t.Boolean() }
    );
    app.put(
        auditPath,
        async () => {
            await database.update(projects).set({ name: 'Edited' });
            return true;
        },
        { response: t.Boolean() }
    );
    const { digest } = permissions(app);
    return {
        ...session,
        request: async (method: string, id: string, details = profile) => {
            const request = await signed(auditPath, digest, { endpoints: [0, 1, 2], method, id, details });
            const response = await app.handle(request);
            expect(response.status).toBe(200);
        }
    };
}

test('edits preserve the creator and stale profiles cannot undo a refresh', async () => {
    const { database, request, close } = await editProject();
    const newer = { ...profile, name: 'Renamed', updated_at: '2026-01-02T00:00:00Z' };
    try {
        await request('POST', subject);
        await request('GET', subject, newer);
        await request('GET', subject);
        await request('PUT', editor);

        const row = await database.query.projects.findFirst({ with: { creator: true, editor: true } });
        expect(row).toMatchObject({
            name: 'Edited',
            creator: { id: subject, name: 'Renamed' },
            editor: { id: editor }
        });
    } finally {
        await close();
    }
}, 15_000);

test('only liveness succeeds without authentication when the database is unavailable', async () => {
    const app = await application();
    const get = async (path: string) => await app.handle(new Request(`http://localhost${path}`));

    const health = await get('/health');
    const ready = await get('/ready');
    const manifest = await get('/solution.json');
    const profileResponse = await get('/api/me');

    expect(await health.json()).toEqual({ ok: true });
    expect(ready.status).toBe(503);
    expect(manifest.status).toBe(401);
    expect(profileResponse.status).toBe(401);
});

test('wrong endpoint, stale catalog and guest grants cannot write', async () => {
    const app = await application();
    const { digest } = permissions(app);
    for (const request of [
        await signed(itemPath, digest, { endpoints: [0], method: 'POST' }),
        await signed(itemPath, '0'.repeat(64), { endpoints: [1], method: 'POST' }),
        await signed(itemPath, digest, { endpoints: [1], guest: true, method: 'POST' })
    ]) {
        const response = await app.handle(request);
        expect(response.status).toBe(403);
    }
    expect(app.store.writes).toBe(0);
});

test('signed reads expose the authenticated subject', async () => {
    const app = await application();
    const request = await signed('/api/me', permissions(app).digest, { endpoints: [0] });
    const response = await app.handle(request);
    expect(await response.text()).toBe(subject);
});

async function adminCookie(app: Pick<Elysia, 'handle'>) {
    const manifest = await app.handle(new Request('http://localhost/solution.json'));
    const data: unknown = await manifest.json();
    if (!Value.Check(manifestSchema, data)) throw new Error('Invalid manifest');
    const admin = data.development_users?.find((item) => item.role === 'admin');
    if (!admin) throw new Error('Missing admin');
    return `longlink-development-user=${encodeURIComponent(JSON.stringify(admin))}`;
}

test('only the local web server can read credentialed development manifests', async () => {
    const local = settings({ LONGLINK_ENV: 'development' });
    const app = longlink(local, connection.database, await frontend(root));
    const url = 'http://localhost:8000/solution.json';
    const origin = 'http://localhost:5173';

    const manifest = await app.handle(new Request(url, { headers: { origin } }));
    const other = await app.handle(new Request(url, { headers: { origin: 'https://example.org' } }));

    expect(manifest.headers.get('Access-Control-Allow-Origin')).toBe(origin);
    expect(manifest.headers.get('Access-Control-Allow-Credentials')).toBe('true');
    expect(other.headers.has('Access-Control-Allow-Origin')).toBeFalse();
});

test('the development server accepts JSON write preflights before role checks', async () => {
    const local = settings({ LONGLINK_ENV: 'development' });
    const app = longlink(local, connection.database, await frontend(root));
    const headers = {
        origin: 'http://localhost:5173',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type'
    };

    const preflight = await app.handle(new Request('http://localhost:8000/api/items', { method: 'OPTIONS', headers }));

    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Methods')).toContain('POST');
    expect(preflight.headers.get('Access-Control-Allow-Headers')).toContain('Content-Type');
});

test('grouped routes replace default grants and enforce the selected development role', async () => {
    const local = settings({ LONGLINK_ENV: 'development' });
    const app = longlink(local, connection.database, await frontend(root)).state('count', 0);
    app.group('/api', (group) =>
        group.post(
            '/approve',
            ({ store }) => {
                store.count += 1;
                return store.count;
            },
            { roles: ['admin'], response: t.Number() }
        )
    );
    const url = 'http://localhost/api/approve';
    const cookie = await adminCookie(app);

    const denied = await app.handle(new Request(url, { method: 'POST' }));
    const approved = await app.handle(new Request(url, { method: 'POST', headers: { cookie } }));

    expect(denied.status).toBe(403);
    expect(await approved.json()).toBe(1);
    expect(app.store.count).toBe(1);
});

test('duplicate roles cannot enter the signed catalog', async () => {
    const app = await application();
    app.get('/api/restricted', () => true, { roles: ['admin', 'admin'], response: t.Boolean() });

    expect(() => permissions(app)).toThrow('Invalid roles');
});

test('signed writes match the route pattern over HTTP', async () => {
    const app = await application();
    const request = await signed(itemPath, permissions(app).digest, { endpoints: [1], method: 'POST' });
    app.listen({ hostname: '127.0.0.1', port: 0 });
    try {
        if (!app.server) throw new Error('Server is not listening');
        const result = await fetch(new URL(itemPath, app.server.url), { method: 'POST', headers: request.headers });
        expect(await result.json()).toBe(42);
        expect(app.store.writes).toBe(1);
    } finally {
        await app.stop();
    }
});

test('guest navigation serves only declared HTML views as inert text', async () => {
    const app = await application();
    const get = async (path: string) => {
        const request = await signed(path, permissions(app).digest, { endpoints: [], guest: true });
        return await app.handle(request);
    };

    const catalog = await get('/solution.json');
    const manifest: unknown = await catalog.json();
    if (!Value.Check(manifestSchema, manifest)) throw new Error('Invalid manifest');
    const response = await get(`/${manifest.views[0].page}`);
    expect(response.headers.get('content-type')).toStartWith('text/plain');
    expect(await response.text()).toBe('Projects');
    const [hidden, runtime] = await Promise.all([get('/views/private.html'), get('/views/runtime.js')]);
    expect([hidden.status, runtime.status]).toEqual([404, 404]);
});

test('local storage keeps nested writes and deletes inside the Solution', async () => {
    const files = storage(settings({ LONGLINK_ENV: 'development' }), `${root}/files`);
    const data = new TextEncoder().encode('sample');
    await files.write('nested/file', data);

    expect(new TextDecoder().decode(await files.read('nested/file'))).toBe('sample');
    await expect(files.write('../src/views/projects.html', data)).rejects.toThrow();
    expect(await Bun.file(`${views}/projects.html`).text()).toBe('Projects');
    await files.delete('nested/file');
    await expect(files.read('nested/file')).rejects.toThrow();
});
