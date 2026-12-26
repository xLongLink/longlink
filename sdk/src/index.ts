import { Elysia, redirect, status, t, type AnyElysia } from 'elysia';
import { sql } from 'drizzle-orm';
import { developmentIdentity, createCatalog, identity, isReadMethod } from './identity';
import { storage } from './storage';
import { synchronize, type Database, type Schema } from './database';
import { actor } from './audit';
import { environmentFields, type Settings } from './settings';
import { manifestSchema, frontend, type Tab } from './views';
import { run } from './runtime';
import { mcp } from './mcp';

export { connect, type Database } from './database';
export { environment, settings } from './settings';
export { permissions, User } from './identity';
export { frontend } from './views';
export { run } from './runtime';
export { audit, users } from './audit';

const ok = t.Object({ ok: t.Boolean() });
type Frontend = Awaited<ReturnType<typeof frontend>>;

async function authorize(
    { request, route }: { request: Request; route: string },
    secret: string,
    catalog: ReturnType<typeof createCatalog>
) {
    if (request.headers.has('upgrade')) return status(403, { detail: 'Upgrade unavailable' });
    if (request.method === 'GET' && (route === '/health' || route === '/ready')) return { user: null };
    const principal = await identity(request, secret);
    if (!principal) return status(401, { detail: 'Authentication required' });
    const { user, access } = principal;
    if (request.method === 'GET' && (route === '/*' || route === '/views.json')) return { user };
    if (!user && (!isReadMethod(request.method) || route === '/mcp'))
        return status(403, { detail: 'Read-only access' });
    if (route === '/mcp') {
        return { user, canCall: catalog.allows.bind(catalog, access) };
    }
    return catalog.allows(access, request.method, route) ? { user } : status(403, { detail: 'Permission denied' });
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

async function ready<S extends Schema>(database: Database<S>) {
    try {
        await database.execute(sql`select 1`);
        return { ok: true };
    } catch {
        return status(503, { ok: false });
    }
}

function developmentCors(app: Elysia) {
    const origin = 'http://localhost:5173';
    app.onRequest(({ request, set }) => {
        const allowed = request.headers.get('origin') === origin;
        if (allowed) {
            set.headers['Access-Control-Allow-Origin'] = origin;
            set.headers['Access-Control-Allow-Credentials'] = 'true';
            set.headers.Vary = 'Origin';
            set.headers['Access-Control-Allow-Methods'] = 'GET, HEAD, POST, PUT, PATCH, DELETE';
            set.headers['Access-Control-Allow-Headers'] = 'Content-Type';
        }
        return allowed && request.method === 'OPTIONS' ? new Response(null, { status: 204 }) : undefined;
    });
}

/** Create an Elysia application with LongLink services and signed endpoint grants. */
function application<S extends Schema>(config: Settings, database: Database<S>, web: Frontend) {
    const app = new Elysia({ strictPath: true, systemRouter: false });
    if (config.mode === 'development') developmentCors(app);
    const catalog = createCatalog(app);
    const files = storage(config);
    return app
        .wrap(actorScope)
        .macro({ roles: (roles: string[]) => ({ detail: { 'x-longlink-roles': roles } }) })
        .derive({ as: 'global' }, () => ({ database, storage: files }))
        .derive({ as: 'global' }, async ({ request, route, cookie }) => {
            if (config.mode === 'production') {
                return await authorize({ request, route }, config.env.LONGLINK_IDENTITY_SECRET, catalog);
            }
            const profile = developmentIdentity(
                config.mode === 'development' ? cookie['longlink-development-user'].value : undefined,
                catalog.profiles()
            );
            if (!profile) return status(401, { detail: 'Invalid development identity' });
            if (route === '/mcp') {
                return { user: profile.user, canCall: catalog.allowsRole.bind(catalog, profile.role) };
            }
            if (!catalog.allowsRole(profile.role, request.method, route)) {
                return status(403, { detail: 'Permission denied' });
            }
            return { user: profile.user };
        })
        .onBeforeHandle({ as: 'global' }, async ({ user, route }) => {
            if (user && route.startsWith('/api/')) await synchronize(database, user);
        })
        .get('/health', () => ({ ok: true }), { response: ok })
        .get('/ready', async () => await ready(database), { response: { 200: ok, 503: ok } })
        .post('/mcp', mcp(app), { parse: 'none', response: t.Any() })
        .get('/mcp', () => new Response(null, { status: 405, headers: { Allow: 'POST' } }), { response: t.Any() })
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

function actorScope(handle: (...args: unknown[]) => unknown) {
    return (...args: unknown[]) => actor.run({}, handle, ...args);
}

interface Options<S extends Schema> {
    tabs?: Tab[];
    assets?: string;
    schema?: S;
}

export type Solution<S extends Schema = Record<string, never>> = ReturnType<typeof application<S>>;

function solution<S extends Schema>({ tabs, assets, schema }: Options<S>) {
    const plugins: ((app: Solution<S>) => AnyElysia)[] = [];
    function create(config: Settings, database: Database<S>, web: Frontend) {
        const app = application(config, database, web);
        for (const plugin of plugins) app.use(plugin);
        return app;
    }
    return {
        create,
        use(plugin: (app: Solution<S>) => AnyElysia) {
            plugins.push(plugin);
            return this;
        },
        async start() {
            if (Bun.argv[2] === 'environments') {
                process.stdout.write(`${JSON.stringify(environmentFields)}\n`);
                return;
            }
            await run(
                'migrations',
                async (config, database) => {
                    const local = config.mode === 'development' && !Bun.argv[2];
                    const web = await frontend(
                        'src/views',
                        local ? `${import.meta.dir}/../dist/web` : 'dist/web',
                        tabs
                    );
                    if (assets !== undefined) {
                        for await (const file of new Bun.Glob('**/*').scan(assets)) {
                            web.files.set(`/assets/${file}`, `${assets}/${file}`);
                        }
                    }
                    return create(config, database, web);
                },
                schema
            );
        }
    };
}

export function longlink<S extends Schema>(config: Settings, database: Database<S>, web: Frontend): Solution<S>;
export function longlink<S extends Schema = Record<string, never>>(
    options?: Options<S>
): ReturnType<typeof solution<S>>;
export function longlink<S extends Schema>(
    options: Options<S> | Settings = {},
    database?: Database<S>,
    web?: Frontend
) {
    if ('mode' in options) {
        if (!database || !web) throw new Error('Missing database or frontend');
        return application(options, database, web);
    }
    return solution(options);
}
