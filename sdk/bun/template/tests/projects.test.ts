import { expect, test } from 'bun:test';
import { connect, frontend, longlink, settings } from 'longlink';
import { env } from '@/env';
import { schema } from '@/models';
import { projectRoutes } from '@/routes/projects';

const config = settings({ LONGLINK_ENV: 'testing' });
const url = 'http://localhost/api/projects';
const root = `${import.meta.dir}/..`;
const assets = new URL('../dist/web', import.meta.resolve('longlink')).pathname;

test('new projects appear in the list', async () => {
    const web = await frontend(`${root}/src/views`, assets);
    const connection = await connect(config, schema);
    try {
        await connection.migrate(`${root}/migrations`);
        const app = longlink({ env, schema }).use(projectRoutes).create(config, connection.database, web);

        const created = await app.handle(
            new Request(url, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ name: 'Launch' })
            })
        );
        const list = await app.handle(new Request(url));

        expect(created.status).toBe(200);
        expect(await list.json()).toEqual([{ id: 1, name: 'Launch' }]);
    } finally {
        await connection.close();
    }
}, 15_000);
