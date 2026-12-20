import { $, sleep } from 'bun';
import { Value } from '@sinclair/typebox/value';
import { Project } from '../template/src/schemas/projects';
import { expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { connect, frontend, longlink, settings } from '@xlonglink/sdk';
import { projects } from '../template/src/models/projects';
import { projectRoutes } from '../template/src/routes/projects';

const config = settings({ LONGLINK_ENV: 'testing' });
const migrationsFolder = 'template/migrations';

test('PGlite keeps project data across migrations and isolates test sessions', async () => {
    const first = await connect(config);
    try {
        await first.migrate(migrationsFolder);
        await first.database.insert(projects).values({ name: 'Bridge' });
        await first.migrate(migrationsFolder);
        expect(await first.database.select().from(projects)).toEqual([{ id: 1, name: 'Bridge' }]);
    } finally {
        await first.close();
    }

    const second = await connect(config);
    try {
        await second.migrate(migrationsFolder);
        expect(await second.database.select().from(projects)).toEqual([]);
    } finally {
        await second.close();
    }
}, 15000);

test.skipIf(Bun.env.TEST_POSTGRES !== '1')(
    'migrations and project CRUD on PostgreSQL',
    async () => {
        const container = (
            await $`docker run --rm -d -p 127.0.0.1::5432 -e POSTGRES_PASSWORD=test postgres:17-alpine`.text()
        ).trim();
        try {
            const address = (await $`docker port ${container} 5432`.text()).trim();
            const url = `postgres://postgres:test@${address}/postgres`;
            for (let attempt = 0; attempt < 50; attempt++) {
                const result = await $`docker exec ${container} pg_isready -h 127.0.0.1 -U postgres`.quiet().nothrow();
                if (result.exitCode === 0) break;
                await sleep(100);
            }
            const database = drizzle(url);
            await migrate(database, { migrationsFolder });
            const web = await frontend('template/src/views', 'dist/web');
            const app = longlink(config, database, web).use(projectRoutes(database));
            app.listen({ hostname: '127.0.0.1', port: 0 });
            const request = async (method: string, path: string, name?: string) => {
                if (!app.server) throw new Error('Server is not listening');
                return await fetch(new URL(path, app.server.url), {
                    method,
                    ...(name !== undefined && {
                        headers: { 'content-type': 'application/json' },
                        body: JSON.stringify({ name })
                    })
                });
            };

            try {
                const path = '/api/projects';
                expect((await request('GET', '/ready')).status).toBe(200);
                expect((await request('POST', path, ' ')).status).toBe(422);
                const created: unknown = await (await request('POST', path, 'Bridge')).json();
                if (!Value.Check(Project, created)) throw new Error('Invalid project');
                const item = `${path}/${created.id}`;
                expect((await request('PUT', item, 'Repairs')).status).toBe(200);
                await migrate(database, { migrationsFolder });
                expect(await (await request('GET', path)).json()).toEqual([{ id: created.id, name: 'Repairs' }]);
                const deleted = await request('DELETE', item);
                expect(deleted.status).toBe(200);
                const missingUpdate = await request('PUT', item, 'Repairs');
                expect(missingUpdate.status).toBe(404);
                const missingDelete = await request('DELETE', item);
                expect(missingDelete.status).toBe(404);
                const remaining = await request('GET', path);
                expect(await remaining.json()).toEqual([]);
            } finally {
                await app.stop();
                await database.$client.end();
            }
        } finally {
            await $`docker rm -f ${container}`.quiet();
        }
    },
    60000
);
