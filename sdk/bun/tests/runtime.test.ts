import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { config, profile, signed, subject } from './identity';
import { Elysia, t } from 'elysia';
import { connect, frontend, longlink, permissions, settings } from 'longlink';
import { storage } from '../src/storage';
import { Value } from '@sinclair/typebox/value';
import { manifestSchema } from '../src/views';
import { environment } from '../src/settings';
import { schema, projects } from '@/models';

const root = await mkdtemp('./.runtime-');
const connection = await connect(config);
const web = `${root}/web`;
const views = `${root}/views`;
const itemPath = '/api/items/42';

beforeAll(async () => {
    await mkdir(`${web}/views`, { recursive: true });
    await mkdir(`${views}/projects`, { recursive: true });
    await Bun.write(`${web}/views/runtime.json`, JSON.stringify({ version: 'a'.repeat(64), modules: {} }));
    for (const path of ['index.html', 'views/runtime.js', 'views/runtime.css']) await Bun.write(`${web}/${path}`, path);
    await Bun.write(`${views}/projects.jsx`, 'Projects');
    await Bun.write(`${views}/projects/[id].jsx`, 'Detail');
});

afterAll(async () => {
    await connection.close();
    await rm(root, { recursive: true });
});

async function application() {
    const app = longlink(config, connection.database, await frontend(views, web));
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
    const app = longlink(config, session.database, await frontend(views, web));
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

test('invalid environment values report the field without exposing secrets', () => {
    const variables = t.Object({ API_KEY: t.String({ minLength: 12 }) });
    const load = () => environment(variables, { API_KEY: 'private' });

    expect(load).toThrow(/^Missing or invalid environment: API_KEY$/u);
});

test('only liveness succeeds without authentication when the database is unavailable', async () => {
    const app = await application();
    const get = async (path: string) => await app.handle(new Request(`http://localhost${path}`));

    const health = await get('/health');
    const ready = await get('/ready');
    const manifest = await get('/views.json');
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
    const manifest = await app.handle(new Request('http://localhost/views.json'));
    const data: unknown = await manifest.json();
    if (!Value.Check(manifestSchema, data)) throw new Error('Invalid manifest');
    const admin = data.development_users?.find((item) => item.role === 'admin');
    if (!admin) throw new Error('Missing admin');
    return `longlink-development-user=${encodeURIComponent(JSON.stringify(admin))}`;
}

test('only the local web server can read credentialed development manifests', async () => {
    const local = settings({ LONGLINK_ENV: 'development' });
    const app = longlink(local, connection.database, await frontend(views, web));
    const url = 'http://localhost:8000/views.json';
    const origin = 'http://localhost:5173';

    const manifest = await app.handle(new Request(url, { headers: { origin } }));
    const other = await app.handle(new Request(url, { headers: { origin: 'https://example.org' } }));

    expect(manifest.headers.get('Access-Control-Allow-Origin')).toBe(origin);
    expect(manifest.headers.get('Access-Control-Allow-Credentials')).toBe('true');
    expect(other.headers.has('Access-Control-Allow-Origin')).toBeFalse();
});

test('the development server accepts JSON write preflights before role checks', async () => {
    const local = settings({ LONGLINK_ENV: 'development' });
    const app = longlink(local, connection.database, await frontend(views, web));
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
    const app = longlink(local, connection.database, await frontend(views, web)).state('count', 0);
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

test('guest navigation resolves catalog paths to JSX and browser assets', async () => {
    const app = await application();
    const text = async (path: string) => {
        const request = await signed(path, permissions(app).digest, { endpoints: [], guest: true });
        const response = await app.handle(request);
        return await response.text();
    };

    const manifest: unknown = JSON.parse(await text('/views.json'));
    if (!Value.Check(manifestSchema, manifest)) throw new Error('Invalid manifest');
    expect(manifest.tabs).toEqual([{ route: '/projects' }]);
    const detail = manifest.views.find((view) => view.route === '/projects/:id');
    if (!detail) throw new Error('Missing project detail view');
    expect(await text(`/${detail.path}`)).toBe('Detail');
    expect(await text('/projects/42')).toBe('index.html');
    expect(await text('/views/runtime.js')).toBe('views/runtime.js');
});

test('local storage keeps nested writes and deletes inside the Solution', async () => {
    const files = storage(settings({ LONGLINK_ENV: 'development' }), `${root}/files`);
    const data = new TextEncoder().encode('sample');
    await files.write('nested/file', data);

    expect(new TextDecoder().decode(await files.read('nested/file'))).toBe('sample');
    await expect(files.write('../views/projects.jsx', data)).rejects.toThrow();
    expect(await Bun.file(`${views}/projects.jsx`).text()).toBe('Projects');
    await files.delete('nested/file');
    await expect(files.read('nested/file')).rejects.toThrow();
});
