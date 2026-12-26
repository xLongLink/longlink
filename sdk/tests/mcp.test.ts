import { afterAll, expect, test } from 'bun:test';
import { t } from 'elysia';
import { connect, longlink, permissions } from 'longlink';
import { config, signed, subject } from './identity';

const connection = await connect(config);
afterAll(async () => await connection.close());

const app = longlink(config, connection.database, {
    files: new Map(),
    manifest: { views: [], tabs: [], runtime: { version: 'a'.repeat(64), modules: {} } }
})
    .get('/api/me', ({ user }) => user?.name ?? '', { response: t.String() })
    .state('writes', 0)
    .post(
        '/api/items/:id',
        ({ user, params, query, body, store }) => {
            store.writes += 1;
            return { actor: user?.id ?? 'guest', id: params.id, name: body.name, tag: query.tag };
        },
        {
            detail: { operationId: 'update_item' },
            params: t.Object({ id: t.Integer() }),
            body: t.Object({ name: t.String() }),
            query: t.Object({ tag: t.String() }),
            response: t.Object({ actor: t.String(), id: t.Integer(), name: t.String(), tag: t.String() })
        }
    );
const { digest } = permissions(app);
const update = { name: 'update_item', arguments: { id: 42, tag: 'one & two', body: { name: 'New' } } };

async function rpc(credentials: Headers, method: string, params: object = {}) {
    const headers = new Headers(credentials);
    headers.set('accept', 'application/json, text/event-stream');
    headers.set('content-type', 'application/json');
    headers.set('mcp-protocol-version', '2025-11-25');
    const response = await app.handle(
        new Request('http://localhost/mcp', {
            method: 'POST',
            headers,
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
        })
    );
    const data: unknown = await response.json();
    return data;
}

test('MCP advertises granted routes with the exact endpoint used by the platform', async () => {
    const writer = await signed('/mcp', digest, { endpoints: [1] });

    const discovery = await rpc(writer.headers, 'tools/list');

    expect(discovery).toMatchObject({
        result: {
            tools: [
                {
                    name: 'update_item',
                    _meta: { longlink: { method: 'POST', path: '/api/items/:id' } },
                    inputSchema: { properties: { body: { type: 'object' }, tag: { type: 'string' } } }
                }
            ]
        }
    });
});

test('MCP calls preserve identity, validate inputs and enforce revoked grants before writes', async () => {
    const writer = await signed('/mcp', digest, { endpoints: [1] });
    const reader = await signed('/mcp', digest, { endpoints: [0] });
    const invalid = { ...update, arguments: { ...update.arguments, id: 'bad' } };

    const allowed = await rpc(writer.headers, 'tools/call', update);
    const revoked = await rpc(reader.headers, 'tools/call', update);
    const rejected = await rpc(writer.headers, 'tools/call', invalid);

    expect(allowed).toMatchObject({
        result: { structuredContent: { actor: subject, id: 42, name: 'New', tag: 'one & two' } }
    });
    expect(revoked).toMatchObject({ result: { isError: true } });
    expect(rejected).toMatchObject({ result: { isError: true } });
    expect(app.store.writes).toBe(1);
});

test('MCP rejects missing credentials and anonymous grants', async () => {
    const guest = await signed('/mcp', digest, { endpoints: [0], guest: true });

    const missing = await rpc(new Headers(), 'tools/list');
    const denied = await rpc(guest.headers, 'tools/list');

    expect(missing).toEqual({ detail: 'Authentication required' });
    expect(denied).toEqual({ detail: 'Read-only access' });
});
