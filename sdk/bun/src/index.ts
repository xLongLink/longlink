import { Elysia, redirect, status, t } from 'elysia';
import { sql } from 'drizzle-orm';
import { developmentIdentity, developmentUsers, createAccessCheck, identity, isReadMethod } from './identity';
import { storage } from './storage';
import type { Database } from './database';
import type { Settings } from './settings';
import { manifestSchema, type frontend } from './views';

export { connect, type Database } from './database';
export { settings } from './settings';
export { permissions, User } from './identity';
export { frontend } from './views';
export { run } from './runtime';

const ok = t.Object({ ok: t.Boolean() });
type Frontend = Awaited<ReturnType<typeof frontend>>;

async function authorize(
    { request, route }: { request: Request; route: string },
    secret: string,
    hasEndpointAccess: ReturnType<typeof createAccessCheck>
) {
    const { method } = request;
    if (request.headers.has('upgrade')) return status(403, { detail: 'Upgrade unavailable' });
    if (method === 'GET' && (route === '/health' || route === '/ready')) return { user: null };
    const principal = await identity(request, secret);
    if (!principal) return status(401, { detail: 'Authentication required' });
    const { user, access } = principal;
    if (!user && !isReadMethod(method)) return status(403, { detail: 'Read-only access' });
    if (method === 'GET' && (route === '/*' || route === '/views.json')) return { user };
    if (!hasEndpointAccess(access, method, route)) return status(403, { detail: 'Permission denied' });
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

/** Create an Elysia application with LongLink services and signed endpoint grants. */
export function longlink(config: Settings, database: Database, web: Frontend) {
    const app = new Elysia({ strictPath: true, systemRouter: false });
    const hasEndpointAccess = createAccessCheck(app);
    return app
        .decorate({ database, storage: storage(config) })
        .derive({ as: 'global' }, async ({ request, route, cookie }) => {
            if (config.mode === 'production') {
                return await authorize({ request, route }, config.env.LONGLINK_IDENTITY_SECRET, hasEndpointAccess);
            }
            const profile = developmentIdentity(
                config.mode === 'development' ? cookie['longlink-development-user'].value : undefined
            );
            if (!profile) return status(401, { detail: 'Invalid development identity' });
            if (profile.role === 'read' && !isReadMethod(request.method)) {
                return status(403, { detail: 'Read-only access' });
            }
            return { user: profile.user };
        })
        .get('/health', () => ({ ok: true }), { response: ok })
        .get(
            '/ready',
            async () => {
                try {
                    await database.execute(sql`select 1`);
                    return { ok: true };
                } catch {
                    return status(503, { ok: false });
                }
            },
            { response: { 200: ok, 503: ok } }
        )
        .get(
            '/views.json',
            () => ({
                ...web.manifest,
                development_users: config.mode === 'development' ? developmentUsers : undefined
            }),
            { response: manifestSchema }
        )
        .get('/*', ({ path }) => serveFrontend(web, path), {
            response: { 200: t.Any(), 404: t.Object({ detail: t.String() }) }
        });
}
