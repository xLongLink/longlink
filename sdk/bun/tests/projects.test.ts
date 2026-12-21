import { $, sleep } from 'bun';
import { Value } from '@sinclair/typebox/value';
import { Project } from '../template/src/schemas/projects';
import { expect, test } from 'bun:test';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { connect, frontend, longlink, settings } from 'longlink';
import { env } from '@/env';
import { schema, projects } from '@/models';
import { projectRoutes } from '../template/src/routes/projects';

const config = settings({ LONGLINK_ENV: 'testing' });
const migrationsFolder = 'template/migrations';

async function withPglite(run: (session: Awaited<ReturnType<typeof connect<typeof schema>>>) => Promise<void>) {
    const session = await connect(config, schema);
    try {
        await session.migrate(migrationsFolder);
        await run(session);
    } finally {
        await session.close();
    }
}

test('PGlite keeps project data across migrations and isolates test sessions', async () => {
    await withPglite(async (first) => {
        await first.database.insert(projects).values({ name: 'Bridge' });
        await first.migrate(migrationsFolder);
        expect(await first.database.select().from(projects)).toMatchObject([
            { id: 1, name: 'Bridge', createdBy: null, updatedBy: null }
        ]);
    });

    await withPglite(async (second) => {
        expect(await second.database.select().from(projects)).toEqual([]);
    });
}, 15_000);

async function postgresUrl(container: string) {
    const address = await $`docker port ${container} 5432`.text();
    for (let attempt = 0; attempt < 50; attempt += 1) {
        const result = await $`docker exec ${container} pg_isready -h 127.0.0.1 -U postgres`.quiet().nothrow();
        if (result.exitCode === 0) return `postgres://postgres:test@${address.trim()}/postgres`;
        await sleep(100);
    }
    throw new Error('PostgreSQL did not become ready');
}

function projectClient(base: URL) {
    return async (method: string, path: string, name?: string) =>
        await fetch(new URL(path, base), {
            method,
            ...(name !== undefined && {
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ name })
            })
        });
}

const projectsPath = '/api/projects';

async function createProject(request: ReturnType<typeof projectClient>) {
    const ready = await request('GET', '/ready');
    expect(ready.status).toBe(200);
    const invalid = await request('POST', projectsPath, ' ');
    expect(invalid.status).toBe(422);
    const response = await request('POST', projectsPath, 'Bridge');
    const created: unknown = await response.json();
    if (!Value.Check(Project, created)) throw new Error('Invalid project');
    return created.id;
}

async function deleteProject(request: ReturnType<typeof projectClient>, item: string) {
    const deleted = await request('DELETE', item);
    expect(deleted.status).toBe(200);
    const missingUpdate = await request('PUT', item, 'Repairs');
    expect(missingUpdate.status).toBe(404);
    const missingDelete = await request('DELETE', item);
    expect(missingDelete.status).toBe(404);
    const remaining = await request('GET', projectsPath);
    expect(await remaining.json()).toEqual([]);
}

async function checkProjects(base: URL, database: PostgresJsDatabase<typeof schema>) {
    const request = projectClient(base);
    const id = await createProject(request);
    const item = `${projectsPath}/${id}`;
    const updated = await request('PUT', item, 'Repairs');
    expect(updated.status).toBe(200);
    await migrate(database, { migrationsFolder, migrationsSchema: 'solution' });
    await checkAudit(database);
    const list = await request('GET', projectsPath);
    expect(await list.json()).toEqual([{ id, name: 'Repairs' }]);
    await deleteProject(request, item);
}

async function checkAudit(database: PostgresJsDatabase<typeof schema>) {
    const row = await database.query.projects.findFirst({ with: { creator: true, editor: true } });
    expect(row?.creator?.email).toBe('write@example.com');
    expect(row?.editor?.email).toBe('write@example.com');
}

async function serveProjects(database: PostgresJsDatabase<typeof schema>) {
    await migrate(database, { migrationsFolder, migrationsSchema: 'solution' });
    const web = await frontend('template/src/views', 'dist/web');
    const app = longlink({ env, schema }).use(projectRoutes).create(config, database, web);
    app.listen({ hostname: '127.0.0.1', port: 0 });
    try {
        if (!app.server) throw new Error('Server is not listening');
        await checkProjects(app.server.url, database);
    } finally {
        await app.stop();
    }
}

test.skipIf(Bun.env.TEST_POSTGRES !== '1')(
    'migrations and project CRUD on PostgreSQL',
    async () => {
        const output =
            await $`docker run --rm -d -p 127.0.0.1::5432 -e POSTGRES_PASSWORD=test postgres:17-alpine`.text();
        const container = output.trim();
        try {
            const database = drizzle({
                connection: { url: await postgresUrl(container), connection: { search_path: 'solution' } },
                schema
            });
            try {
                await serveProjects(database);
            } finally {
                await database.$client.end();
            }
        } finally {
            await $`docker rm -f ${container}`.quiet();
        }
    },
    60_000
);
