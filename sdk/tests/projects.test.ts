import { $, sleep } from 'bun';
import { Value } from '@sinclair/typebox/value';
import { t } from 'elysia';
import { Project } from '../template/src/schemas/projects';
import { expect, test } from 'bun:test';
import { connect, settings } from 'longlink';
import { mkdtemp, rm } from 'node:fs/promises';
import { config, profile, signed } from './identity';
import { schema, projects } from '@/models';

const local = settings({ LONGLINK_ENV: 'testing' });
const migrationsFolder = 'template/migrations';

async function withPglite(run: (session: Awaited<ReturnType<typeof connect<typeof schema>>>) => Promise<void>) {
    const session = await connect(local, schema);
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

async function provision(container: string) {
    for (let attempt = 0; attempt < 50; attempt += 1) {
        const result = await $`docker exec ${container} pg_isready -h 127.0.0.1 -U postgres`.quiet().nothrow();
        if (result.exitCode === 0) {
            const setup = `CREATE ROLE solution LOGIN PASSWORD 'test';
                CREATE SCHEMA solution;
                GRANT CONNECT ON DATABASE postgres TO solution;
                GRANT USAGE, CREATE ON SCHEMA solution TO solution;`;
            await $`docker exec ${container} psql -U postgres -v ON_ERROR_STOP=1 -c ${setup}`.quiet();
            return;
        }
        await sleep(100);
    }
    throw new Error('PostgreSQL did not become ready');
}

function projectClient(base: URL, catalog: string) {
    return async (method: string, path: string, name?: string) => {
        const { headers } = await signed(path, catalog, { method, endpoints: [0, 1, 2, 3, 4] });
        if (name !== undefined) headers.set('content-type', 'application/json');
        return await fetch(new URL(path, base), {
            method,
            headers,
            ...(name !== undefined && { body: JSON.stringify({ name }) })
        });
    };
}

const projectsPath = '/api/projects';

async function createProject(request: ReturnType<typeof projectClient>) {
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

async function checkProjects(
    request: ReturnType<typeof projectClient>,
    database: ReturnType<typeof settings>,
    migrate: () => Promise<void>
) {
    const id = await createProject(request);
    const item = `${projectsPath}/${id}`;
    const updated = await request('PUT', item, 'Repairs');
    expect(updated.status).toBe(200);
    await migrate();
    await checkAudit(database);
    const list = await request('GET', projectsPath);
    expect(await list.json()).toEqual([{ id, name: 'Repairs' }]);
    await deleteProject(request, item);
}

async function checkAudit(database: ReturnType<typeof settings>) {
    const session = await connect(database, schema);
    try {
        const row = await session.database.query.projects.findFirst({ with: { creator: true, editor: true } });
        expect(row?.creator?.email).toBe(profile.email);
        expect(row?.editor?.email).toBe(profile.email);
    } finally {
        await session.close();
    }
}

function runtimeEnvironment(ca: string) {
    if (config.mode !== 'production') throw new Error('Expected production settings');
    return {
        ...config.env,
        LONGLINK_DATABASE_PORT: '5432',
        LONGLINK_DATABASE_NAME: 'postgres',
        LONGLINK_DATABASE_USERNAME: 'solution',
        LONGLINK_DATABASE_SCHEMA: 'solution',
        LONGLINK_DATABASE_CERTIFICATE: ca
    };
}

async function migrationArgs() {
    const template = Bun.file(`${import.meta.dir}/../../api/src/.static/kubernetes/solution.yml`);
    const documents = Bun.YAML.parse(await template.text());
    const container = t.Object({ args: t.Array(t.String()), command: t.Optional(t.Never()) });
    const pod = t.Object({ spec: t.Object({ containers: t.Array(container) }) });
    const job = t.Object({ spec: t.Object({ template: pod }) });
    if (!Array.isArray(documents) || !Value.Check(job, documents[0])) throw new Error('Invalid migration Job');
    return documents[0].spec.template.spec.containers[0].args;
}

async function readyClient(container: string, image: string) {
    const address = await $`docker port ${container} 8000`.text();
    const base = new URL(`http://${address.trim()}`);
    await $`curl --retry 10 --retry-all-errors --retry-delay 1 -fsS ${base.href}ready`.quiet();
    const health = await fetch(new URL('/health', base));
    expect(health.status).toBe(200);
    const labels =
        await $`docker image inspect --format '{{index .Config.Labels "dev.longlink.permissions"}}' ${image}`.text();
    const digest = new Bun.CryptoHasher('sha256').update(labels.trim()).digest('hex');
    await checkProjectTool(base, digest);
    return projectClient(base, digest);
}

async function checkProjectTool(base: URL, digest: string) {
    const { headers } = await signed('/mcp', digest, { endpoints: [0, 1, 2, 3, 4] });
    headers.set('accept', 'application/json, text/event-stream');
    headers.set('content-type', 'application/json');
    headers.set('mcp-protocol-version', '2025-11-25');
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_projects' } });
    const response = await fetch(new URL('/mcp', base), { method: 'POST', headers, body });
    expect(await response.json()).toMatchObject({ result: { structuredContent: { result: [] } } });
}

async function serveProjects(container: string, image: string, env: ReturnType<typeof runtimeEnvironment>) {
    const options = [
        '--rm',
        '--read-only',
        '--tmpfs',
        '/tmp',
        '--network',
        `container:${container}`,
        ...Object.entries(env).flatMap(([key, value]) => ['-e', `${key}=${value}`])
    ];
    const args = await migrationArgs();
    const migrate = async () => {
        await $`docker run ${options} ${image} ${args}`;
    };
    await migrate();
    const server = await $`docker run -d ${options} ${image}`.text();
    try {
        const address = await $`docker port ${container} 5432`.text();
        const database = settings({
            ...env,
            LONGLINK_DATABASE_HOST: '127.0.0.1',
            LONGLINK_DATABASE_PORT: address.trim().split(':')[1]
        });
        await checkProjects(await readyClient(container, image), database, migrate);
    } finally {
        await $`docker rm -f ${server.trim()}`.quiet().nothrow();
    }
}

async function startPostgres(directory: string) {
    await $`openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost -addext subjectAltName=DNS:localhost,IP:127.0.0.1 -keyout ${directory}/key -out ${directory}/cert`.quiet();
    const start = `cp /tls/key /tls/cert /tmp && chown postgres /tmp/key && chmod 600 /tmp/key &&
        exec docker-entrypoint.sh postgres -c ssl=on -c ssl_cert_file=/tmp/cert -c ssl_key_file=/tmp/key`;
    const output =
        await $`docker run --rm -d -p 127.0.0.1::5432 -p 127.0.0.1::8000 -v ${directory}:/tls:ro -e POSTGRES_PASSWORD=test postgres:17-alpine sh -c ${start}`.text();
    return output.trim();
}

test.skipIf(Bun.env.SOLUTION_IMAGE === undefined)(
    'the packaged Solution migrates with schema-only grants and serves signed project CRUD',
    async () => {
        const image = Bun.env.SOLUTION_IMAGE;
        if (image === undefined) throw new Error('Missing Solution image');
        const directory = await mkdtemp(`${import.meta.dir}/.tls-`);
        try {
            const container = await startPostgres(directory);
            try {
                await provision(container);
                await serveProjects(container, image, runtimeEnvironment(await Bun.file(`${directory}/cert`).text()));
            } finally {
                await $`docker rm -f ${container}`.quiet().nothrow();
            }
        } finally {
            await rm(directory, { recursive: true });
        }
    },
    60_000
);
