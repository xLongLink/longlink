import { expect, test } from 'bun:test';
import { connect, frontend, longlink, settings } from 'longlink';
import { schema } from '@/models';
import { projectRoutes, projectView } from '@/routes/projects';

const config = settings({ LONGLINK_ENV: 'testing' });
const url = 'http://localhost/api/projects';
const root = `${import.meta.dir}/..`;

test('new projects appear in the list', async () => {
    const web = await frontend(root);
    const connection = await connect(config, schema);
    try {
        await connection.migrate(`${root}/migrations`);
        const app = longlink({ schema }).use(projectRoutes).use(projectView).create(config, connection.database, web);

        const created = await app.handle(
            new Request(url, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ name: 'Launch' })
            })
        );
        const [list, page] = await Promise.all([
            app.handle(new Request(url)),
            app.handle(new Request('http://localhost/api/views/projects'))
        ]);

        expect([created.status, await list.json()]).toEqual([200, [{ id: 1, name: 'Launch' }]]);
        expect(await page.text()).toContain('<li>Launch</li>');
    } finally {
        await connection.close();
    }
}, 15_000);
