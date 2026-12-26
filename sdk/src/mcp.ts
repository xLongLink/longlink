import type { AnyElysia } from 'elysia';
import type { Tool } from '@modelcontextprotocol/server';

type Fields = NonNullable<Tool['inputSchema']['properties']>;
type Arguments = Record<string, unknown>;
interface Route {
    method: string;
    path: string;
    hooks: {
        detail?: { operationId?: string; description?: string; summary?: string; hide?: boolean };
        params?: { properties?: Fields };
        query?: { properties?: Fields; required?: string[] };
        body?: Fields;
    };
}

function schema({ path, hooks }: Route): Tool['inputSchema'] {
    const properties: Fields = { ...hooks.query?.properties, ...hooks.params?.properties };
    const required = new Set(hooks.query?.required);
    for (const part of path.split('/').filter((segment) => segment.startsWith(':'))) {
        const key = part.slice(1);
        properties[key] ??= { type: 'string' };
        required.add(key);
    }
    if (hooks.body) {
        properties.body = hooks.body;
        required.add('body');
    }
    return { type: 'object', properties, required: [...required], additionalProperties: false };
}

function operation(route: Route) {
    const { method, path, hooks } = route;
    const name =
        hooks.detail?.operationId ?? `${method.toLowerCase()}_${path.slice(5).replaceAll(/[^a-zA-Z0-9_.-]+/gu, '_')}`;
    const tool: Tool = {
        name,
        description: hooks.detail?.description ?? hooks.detail?.summary ?? `${method} ${path}`,
        inputSchema: schema(route),
        _meta: { longlink: { method, path } }
    };
    return { method, path, tool, query: Object.keys(hooks.query?.properties ?? {}) };
}

type Operation = ReturnType<typeof operation>;

function discover(routes: Route[]) {
    const operations = new Map<string, Operation>();
    for (const route of routes) {
        if (
            route.path.startsWith('/api/') &&
            route.hooks.detail?.hide !== true &&
            !['OPTIONS', 'HEAD'].includes(route.method)
        ) {
            const entry = operation(route);
            if (operations.has(entry.tool.name)) throw new Error(`Duplicate MCP operation: ${entry.tool.name}`);
            operations.set(entry.tool.name, entry);
        }
    }
    return operations;
}

function failure(message: string) {
    return { isError: true, content: [{ type: 'text' as const, text: message }] };
}

function scalar(value: unknown) {
    return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

function resolvePath(path: string, args: Arguments) {
    const parts = path.split('/');
    for (const [index, part] of parts.entries()) {
        if (part.startsWith(':')) {
            const value = args[part.slice(1)];
            if (!scalar(value) || value === '' || value === '.' || value === '..' || /[/\\]/u.test(String(value)))
                return null;
            parts[index] = encodeURIComponent(value);
        }
    }
    return parts.join('/');
}

function target(entry: Operation, args: Arguments) {
    const path = resolvePath(entry.path, args);
    if (path === null) return null;
    const url = new URL(path, 'http://solution');
    for (const key of entry.query) {
        if (Object.hasOwn(args, key)) {
            const value = args[key];
            if (!scalar(value)) return null;
            url.searchParams.set(key, String(value));
        }
    }
    return url;
}

function businessRequest(request: Request, entry: Operation, args: Arguments) {
    const url = target(entry, args);
    if (!url || Object.keys(args).some((key) => !Object.hasOwn(entry.tool.inputSchema.properties ?? {}, key)))
        return null;
    const headers = new Headers();
    for (const key of ['x-longlink-identity', 'authorization', 'cookie']) {
        const value = request.headers.get(key);
        if (value !== null) headers.set(key, value);
    }
    const body = JSON.stringify(args.body);
    if (body !== undefined) headers.set('content-type', 'application/json');
    return new Request(url, { method: entry.method, headers, body, signal: request.signal });
}

async function result(response: Response) {
    if (!response.ok) return failure(`Solution returned HTTP ${response.status}`);
    const text = await response.text();
    const json = response.headers.get('content-type')?.includes('application/json') === true;
    const value: unknown = json && text !== '' ? JSON.parse(text) : text;
    const structuredContent =
        typeof value === 'object' && value !== null && !Array.isArray(value) ? value : { result: value };
    return { content: [{ type: 'text' as const, text }], structuredContent };
}

/** Keep transport state and signed credentials local to one gateway request. */
async function handle(app: AnyElysia, request: Request, catalog: Map<string, Operation>) {
    const { Server, WebStandardStreamableHTTPServerTransport } = await import('@modelcontextprotocol/server');
    const server = new Server({ name: 'longlink', version: '1' }, { capabilities: { tools: {} } });
    server.setRequestHandler('tools/list', () => ({ tools: Array.from(catalog.values(), ({ tool }) => tool) }));
    server.setRequestHandler('tools/call', async ({ params }) => {
        const entry = catalog.get(params.name);
        if (!entry) return failure('HTTP 403: Permission denied');
        const call = businessRequest(request, entry, params.arguments ?? {});
        if (!call) return failure('Invalid tool arguments');
        return await result(await app.handle(call));
    });
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
    await server.connect(transport);
    try {
        return await transport.handleRequest(request);
    } finally {
        await server.close();
    }
}

interface McpContext {
    request: Request;
    canCall?: (method: string, path: string) => boolean;
}

export function mcp(app: AnyElysia) {
    let operations: Map<string, Operation> | null = null;
    return async ({ request, canCall }: McpContext) => {
        const origin = request.headers.get('origin');
        if (!canCall || (origin !== null && origin !== new URL(request.url).origin)) {
            return new Response(null, { status: 403 });
        }
        operations ??= discover(app.routes);
        const allowed = new Map([...operations].filter(([, entry]) => canCall(entry.method, entry.path)));
        return handle(app, request, allowed);
    };
}
