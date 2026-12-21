import { jwtVerify } from 'jose';
import { t, type AnyElysia } from 'elysia';
import { Value } from '@sinclair/typebox/value';

const access = t.Object({
    catalog: t.String({ pattern: '^[a-f0-9]{64}$' }),
    endpoints: t.Array(t.Integer({ minimum: 0, maximum: 511 }), { maxItems: 512 })
});
const profile = t.Object({
    name: t.String({ maxLength: 255 }),
    email: t.String({ format: 'email', maxLength: 254 }),
    avatar: t.Optional(t.String({ maxLength: 2048 })),
    updated_at: t.String({ format: 'date-time' })
});
export const User = t.Object({ id: t.String({ format: 'uuid' }), ...profile.properties });
const builtins = [
    {
        role: 'read',
        user: {
            id: '00000000-0000-0000-0000-000000000002',
            name: 'Read user',
            email: 'read@example.com',
            avatar: '',
            updated_at: '1970-01-01T00:00:00Z'
        }
    },
    {
        role: 'write',
        user: {
            id: '00000000-0000-0000-0000-000000000003',
            name: 'Write user',
            email: 'write@example.com',
            avatar: '',
            updated_at: '1970-01-01T00:00:00Z'
        }
    }
];

const selection = t.Object({ user: t.Object({ id: t.String() }) });

function developmentUsers(endpoints: Endpoint[]) {
    const roles = new Set(endpoints.flatMap((endpoint) => endpoint.roles));
    roles.delete('read');
    roles.delete('write');
    return [
        ...builtins,
        ...[...roles].toSorted().map((role) => {
            const id = new Bun.CryptoHasher('sha256').update(role).digest('hex');
            return {
                role,
                user: {
                    ...builtins[1].user,
                    name: `${role} user`,
                    email: `${role}@example.com`,
                    id: `${id.slice(0, 8)}-0000-4000-8000-${id.slice(8, 20)}`
                }
            };
        })
    ];
}

export function developmentIdentity(value: unknown, users: typeof builtins) {
    if (value === undefined) return builtins[1];
    let selected: unknown = value;
    if (typeof value === 'string') {
        try {
            selected = JSON.parse(value);
        } catch {
            return null;
        }
    }
    if (!Value.Check(selection, selected)) return null;
    return users.find(({ user }) => user.id === selected.user.id) ?? null;
}

const claims = t.Union([
    t.Object({ sub: t.Literal('anonymous'), profile: t.Null(), access }),
    t.Object({ sub: t.String({ format: 'uuid' }), profile, access })
]);
export function isReadMethod(method: string) {
    return method === 'GET' || method === 'HEAD' || method === 'OPTIONS';
}

const roleNames = t.Array(t.String({ pattern: '^[a-z][a-z0-9_-]{0,63}$' }), { maxItems: 64, uniqueItems: true });
interface Endpoint {
    path: string;
    roles: string[];
    method: string;
}
interface Route {
    path: string;
    method: string;
    hooks: { detail?: { 'x-longlink-roles'?: unknown } };
}
declare module 'elysia/types' {
    interface DocumentDecoration {
        'x-longlink-roles'?: string[];
    }
}

const key = (endpoint: Endpoint) => `${endpoint.method} ${endpoint.path}`;

/** Match the Platform's sorted endpoint indices and serialized field order. */
export function permissions(app: AnyElysia) {
    const endpoints = app.routes
        .filter(({ path }) => path.startsWith('/api/'))
        .map(({ path, method, hooks }: Route) => {
            const read = isReadMethod(method);
            if (!read && !['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) {
                throw new Error(`Unsupported method: ${method}`);
            }
            const declared = hooks.detail?.['x-longlink-roles'];
            const defaults = read ? ['read', 'write'] : ['write'];
            const roles = declared === undefined ? defaults : declared;
            if (!Value.Check(roleNames, roles)) throw new Error(`Invalid roles: ${method} ${path}`);
            return { path, roles, method };
        });
    endpoints.sort((left, right) => {
        const leftKey = key(left);
        const rightKey = key(right);
        if (leftKey === rightKey) return 0;
        return leftKey < rightKey ? -1 : 1;
    });
    if (
        new Set(endpoints.map((endpoint) => key(endpoint))).size !== endpoints.length ||
        endpoints.length > 512 ||
        endpoints.some(({ path }) => path.length > 512)
    ) {
        throw new Error('Invalid endpoint catalog');
    }
    const catalog = JSON.stringify({ endpoints });
    if (Buffer.byteLength(catalog) > 262_144) throw new Error('Endpoint catalog too large');
    const digest = new Bun.CryptoHasher('sha256').update(catalog).digest('hex');
    return { catalog, digest, endpoints };
}

/** Build the catalog on first use, after the Solution registers its routes. */
export function createCatalog(app: AnyElysia) {
    let catalog: ReturnType<typeof permissions> | null = null;
    let users: typeof builtins | null = null;
    return {
        profiles() {
            catalog ??= permissions(app);
            users ??= developmentUsers(catalog.endpoints);
            return users;
        },
        allows(grants: typeof access.static, method: string, route: string) {
            catalog ??= permissions(app);
            if (grants.catalog !== catalog.digest) return false;
            const index = catalog.endpoints.findIndex((item) => item.method === method && item.path === route);
            return index !== -1 && grants.endpoints.includes(index);
        },
        allowsRole(role: string, method: string, route: string) {
            catalog ??= permissions(app);
            const endpoint = catalog.endpoints.find((item) => item.method === method && item.path === route);
            return endpoint ? endpoint.roles.includes(role) : !route.startsWith('/api/');
        }
    };
}

/** Verify the signed principal before exposing any profile or grants. */
export async function identity(request: Request, secret: string) {
    const token = request.headers.get('x-longlink-identity');
    if (token === null || token === '') return null;
    try {
        const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
            algorithms: ['HS256'],
            audience: 'longlink:identity',
            requiredClaims: ['exp', 'iat', 'sub'],
            maxTokenAge: 300
        });
        if (!Value.Check(claims, payload)) return null;
        const user = payload.profile && { ...payload.profile, id: payload.sub };
        return { user, access: payload.access };
    } catch {
        return null;
    }
}
