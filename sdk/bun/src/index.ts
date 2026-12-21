import { Elysia, redirect, status, t, type AnyElysia } from 'elysia';
import { sql } from 'drizzle-orm';
import { developmentIdentity, createCatalog, identity, isReadMethod } from './identity';
import { storage } from './storage';
import type { Database } from './database';
import { environment, type Settings } from './settings';
import { manifestSchema, frontend, type Tab } from './views';
import { run } from './runtime';
import type { TObject } from '@sinclair/typebox';

export { connect, type Database } from './database';
export { settings } from './settings';
export { permissions, User } from './identity';
export { frontend } from './views';
export { run } from './runtime';

const ok = t.Object({ ok: t.Boolean() });
const empty = t.Object({});
type Frontend = Awaited<ReturnType<typeof frontend>>;

async function authorize(
    { request, route }: { request: Request; route: string },
    secret: string,
    catalog: ReturnType<typeof createCatalog>
) {
    const { method } = request;
    if (request.headers.has('upgrade')) return status(403, { detail: 'Upgrade unavailable' });
    if (method === 'GET' && (route === '/health' || route === '/ready')) return { user: null };
    const principal = await identity(request, secret);
    if (!principal) return status(401, { detail: 'Authentication required' });
    const { user, access } = principal;
    if (!user && !isReadMethod(method)) return status(403, { detail: 'Read-only access' });
    if (method === 'GET' && (route === '/*' || route === '/views.json')) return { user };
    if (!catalog.allows(access, method, route)) return status(403, { detail: 'Permission denied' });
    return { user };
}

function serveFrontend(web: Frontend, path: string) {
    const file = web.files.get(path.replaceAll(/%5B/giu, '[').replaceAll(/%5D/giu, ']'));
    if (file !== undefined) {
        const source = file.endsWith('.jsx');
        return new Response(Bun.file(file), source ? { headers: { 'content-type': 'text/plain; charset=utf-8' } } : {});
    }
    if (path === '/' && web.manifest.tabs.length > 0) return redirect(web.manifest.tabs[0].route);
    if (['/api/', '/assets/', '/views/', '/_longlink/'].some((prefix) => path.startsWith(prefix))) {
        return status(404, { detail: 'Not found' });
    }
    const index = web.files.get('/index.html');
    if (index === undefined) throw new Error('Missing frontend asset: /index.html');
    return new Response(Bun.file(index));
}

async function ready(database: Database) {
    try {
        await database.execute(sql`select 1`);
        return { ok: true };
    } catch {
        return status(503, { ok: false });
    }
}

/** Create an Elysia application with LongLink services and signed endpoint grants. */
function application<T extends TObject>(
    config: Settings,
    database: Database,
    { web, schema }: { web: Frontend; schema: T }
) {
    const app = new Elysia({ strictPath: true, systemRouter: false });
    const catalog = createCatalog(app);
    const files = storage(config);
    const env = Bun.argv[2] === 'permissions' ? undefined : environment(schema);
    return app
        .macro({ roles: (roles: string[]) => ({ detail: { 'x-longlink-roles': roles } }) })
        .derive({ as: 'global' }, () => {
            if (env === undefined) throw new Error('Environment unavailable during inspection');
            return { database, storage: files, env };
        })
        .derive({ as: 'global' }, async ({ request, route, cookie }) => {
            if (config.mode === 'production') {
                return await authorize({ request, route }, config.env.LONGLINK_IDENTITY_SECRET, catalog);
            }
            const profile = developmentIdentity(
                config.mode === 'development' ? cookie['longlink-development-user'].value : undefined,
                catalog.profiles()
            );
            if (!profile) return status(401, { detail: 'Invalid development identity' });
            if (!catalog.allowsRole(profile.role, request.method, route)) {
                return status(403, { detail: 'Permission denied' });
            }
            return { user: profile.user };
        })
        .get('/health', () => ({ ok: true }), { response: ok })
        .get('/ready', async () => await ready(database), { response: { 200: ok, 503: ok } })
        .get(
            '/views.json',
            () => ({
                ...web.manifest,
                development_users: config.mode === 'development' ? catalog.profiles() : undefined
            }),
            { response: manifestSchema }
        )
        .get('/*', ({ path }) => serveFrontend(web, path), {
            response: { 200: t.Any(), 404: t.Object({ detail: t.String() }) }
        });
}

interface Options<T extends TObject> {
    tabs?: Tab[];
    env?: T;
}

export type Solution<T extends TObject = TObject> = ReturnType<typeof application<T>>;

function solution<T extends TObject>({ tabs, env }: Options<T>) {
    const plugins: ((app: Solution<T>) => AnyElysia)[] = [];
    function create(config: Settings, database: Database, web: Frontend) {
        const app = application(config, database, { web, schema: env ?? empty });
        for (const plugin of plugins) app.use(plugin);
        return app;
    }
    return {
        create,
        use(plugin: (app: Solution<T>) => AnyElysia) {
            plugins.push(plugin);
            return this;
        },
        async start() {
            if (Bun.argv[2] === 'environments') {
                const fields = Object.entries(env?.properties ?? {}).map(([name, field]) => ({
                    name,
                    required: env?.required?.includes(name) === true && field.default === undefined,
                    description: field.description
                }));
                process.stdout.write(`${JSON.stringify(fields)}\n`);
                return;
            }
            await run('migrations', async (config, database) => {
                const web = await frontend('src/views', 'dist/web', tabs);
                return create(config, database, web);
            });
        }
    };
}

export function longlink(config: Settings, database: Database, web: Frontend): Solution<typeof empty>;
export function longlink<T extends TObject = typeof empty>(options?: Options<T>): ReturnType<typeof solution<T>>;
export function longlink<T extends TObject>(options: Options<T> | Settings = {}, database?: Database, web?: Frontend) {
    if ('mode' in options) {
        if (!database || !web) throw new Error('Missing database or frontend');
        return application(options, database, { web, schema: empty });
    }
    return solution(options);
}
