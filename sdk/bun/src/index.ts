import { Elysia, redirect, status, t, type AnyElysia } from 'elysia';
import { sql } from 'drizzle-orm';
import { developmentIdentity, createCatalog, identity, isReadMethod } from './identity';
import { storage } from './storage';
import { synchronize, type Database, type Schema } from './database';
import { actor } from './audit';
import { environment, type Settings } from './settings';
import { manifestSchema, frontend, type Tab } from './views';
import { run } from './runtime';
import type { TObject } from '@sinclair/typebox';

export { connect, type Database } from './database';
export { settings } from './settings';
export { permissions, User } from './identity';
export { frontend } from './views';
export { run } from './runtime';
export { audit, users } from './audit';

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
function application<T extends TObject, S extends Schema>(
    config: Settings,
    database: Database<S>,
    { web, schema }: { web: Frontend; schema: T }
) {
    const app = new Elysia({ strictPath: true, systemRouter: false });
    if (config.mode === 'development') developmentCors(app);
    const catalog = createCatalog(app);
    const files = storage(config);
    const env = Bun.argv[2] === 'permissions' ? undefined : environment(schema);
    return app
        .wrap(actorScope)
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
        .onBeforeHandle({ as: 'global' }, async ({ user, route }) => {
            if (user && route.startsWith('/api/')) await synchronize(database, user);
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

function actorScope(handle: (...args: unknown[]) => unknown) {
    return (...args: unknown[]) => actor.run({}, handle, ...args);
}

interface Options<T extends TObject, S extends Schema> {
    tabs?: Tab[];
    assets?: string;
    env?: T;
    schema?: S;
}

export type Solution<T extends TObject = TObject, S extends Schema = Record<string, never>> = ReturnType<
    typeof application<T, S>
>;

function solution<T extends TObject, S extends Schema>({ tabs, assets, env, schema }: Options<T, S>) {
    const plugins: ((app: Solution<T, S>) => AnyElysia)[] = [];
    function create(config: Settings, database: Database<S>, web: Frontend) {
        const app = application(config, database, { web, schema: env ?? empty });
        for (const plugin of plugins) app.use(plugin);
        return app;
    }
    return {
        create,
        use(plugin: (app: Solution<T, S>) => AnyElysia) {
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

export function longlink<S extends Schema>(
    config: Settings,
    database: Database<S>,
    web: Frontend
): Solution<typeof empty, S>;
export function longlink<T extends TObject = typeof empty, S extends Schema = Record<string, never>>(
    options?: Options<T, S>
): ReturnType<typeof solution<T, S>>;
export function longlink<T extends TObject, S extends Schema>(
    options: Options<T, S> | Settings = {},
    database?: Database<S>,
    web?: Frontend
) {
    if ('mode' in options) {
        if (!database || !web) throw new Error('Missing database or frontend');
        return application(options, database, { web, schema: empty });
    }
    return solution(options);
}
