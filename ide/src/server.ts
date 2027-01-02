import { basename } from 'node:path';

import Ajv from 'ajv';
import type { ServerWebSocket } from 'bun';

import protocol from '../protocol.json';
import { workspaceRoot } from './cli';
import { workstation } from './workstation';
import type { Admission } from './admission';
import { createChats, openCodeMode } from './chats';
import { compare } from './diff';
import { recovery } from './recovery';
import { createProcesses } from './processes';
import { Languages } from './languages';
import type { Credentials, DiffRequest, Operation, TerminalInput, Workspace } from './protocol';
import { binaryLimit, createWorkspace } from './workspace';

type Client = ServerWebSocket<{
    languages?: Languages;
    pending?: boolean;
    deadline?: Timer;
    terminal: boolean;
    pty?: Bun.Terminal;
    persistent?: boolean;
}>;
const args = process.argv.slice(2);
if (!await workstation(args, serve)) serve(await workspaceRoot(args));

function serve(root: string, admission?: Admission) {
    const terminals = (Bun.env.VSWORK_TERMINAL ?? '1') === '1' && process.platform === 'linux';
    const agent = Bun.env.VSWORK_OPENCODE === '1';
    if (agent && !terminals) throw new Error('OpenCode requires terminal access on Linux.');
    if (agent && !Bun.which('opencode')) throw new Error('Install OpenCode before enabling --opencode.');
    let chats: ReturnType<typeof createChats> | undefined;
    let requests = 0;
    const name = basename(root);
    const clients = new Set<Client>();
    const workspace = createWorkspace(root, (change) => {
        for (const client of clients) {
            if (!client.data.terminal) client.send(JSON.stringify(change));
        }
    });
    const processes = createProcesses(workspace.taskDirectory);
    const lifecycle = Bun.env.LIFECYCLE ?? 'persistent';
    if (lifecycle !== 'managed' && lifecycle !== 'persistent') {
        throw new Error('LIFECYCLE must be managed or persistent.');
    }
    const managed = !admission && lifecycle === 'managed';
    const idle = Number(Bun.env.IDLE_MS ?? (managed ? 30_000 : 1_800_000));
    const token = Bun.env.VSWORK_TOKEN || crypto.randomUUID();
    function authorized(value: string) {
        return admission ? admission.remaining(value) > 0 : value === token;
    }
    const origin = new URL(Bun.env.WEB_ORIGIN ?? 'https://www.longlink.dev').origin;
    let shutdown: Timer | undefined;
    if (!Number.isSafeInteger(idle) || idle < 1 || idle > 2147483647) throw new Error('Invalid IDLE_MS.');

    function scheduleShutdown() {
        if (managed && !clients.size && !requests) shutdown = setTimeout(stop, idle);
    }

    async function send(client: Client, request: Operation) {
        client.data.pending = true;
        const reply = request.op === 'processes' ? await processes.handle(request)
            : request.op === 'language' ? await (client.data.languages ??= new Languages()).handle(request)
            : await workspace.handle(request);
        client.data.pending = false;
        if (clients.has(client)) client.send(JSON.stringify(reply));
    }

    const ajv = new Ajv();
    const credentials = ajv.compile<Credentials>(protocol.properties.credentials);
    const terminalInput = ajv.compile<TerminalInput>(protocol.properties.terminal);
    const request = ajv.compile<Operation>(protocol.properties.request);
    const diff = ajv.compile<DiffRequest>(protocol.properties.diff);

    function operation(value: unknown): value is Operation {
        if (!request(value)) return false;
        switch (value.op) {
            case 'processes':
                return terminals && (!value.action || !!value.id);
            case 'git':
                return terminals && (!value.value || (value.value.length <= 16384 && !value.value.includes('\0')));
            case 'search':
                if (value.symbols !== undefined) return value.fuzzy === undefined && value.pattern === undefined;
                return value.fuzzy === undefined
                    ? !value.pattern || value.pattern.length < 8192
                    : value.pattern === undefined && value.fuzzy.length < 8192;
            default:
                return true;
        }
    }

    const server = Bun.serve<Client['data']>({
        hostname: '127.0.0.1',
        port: admission ? 0 : Number(Bun.env.PORT ?? 8787),
        maxRequestBodySize: binaryLimit,
        async fetch(req, server) {
            const { pathname: path, searchParams } = new URL(req.url);
            const from = req.headers.get('origin');
            if (from && from !== origin) {
                return new Response(null, { status: 403 });
            }
            const headers = {
                'Access-Control-Allow-Origin': origin,
                'Access-Control-Allow-Headers': 'Authorization, Content-Type, If-Match',
                'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS',
                'Access-Control-Expose-Headers': 'ETag',
                'Cache-Control': 'no-store'
            };
            if (req.method === 'OPTIONS') {
                if (from === origin && req.headers.get('Access-Control-Request-Private-Network') === 'true') {
                    return new Response(null, { headers: { ...headers, 'Access-Control-Allow-Private-Network': 'true' } });
                }
                return new Response(null, { headers });
            }
            if (path === '/v1/health') {
                return Response.json({ status: 'ok' }, { headers });
            }
            const terminal = path === '/v1/terminal' && terminals;
            if ((path === '/v1/workspace' || terminal) && server.upgrade(req, { data: { terminal } })) {
                return;
            }
            const authorization = req.headers.get('authorization') ?? '';
            const bearer = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
            if (admission && path === '/v1/session' && req.method === 'POST') {
                const session = admission.exchange(bearer);
                return session ? Response.json(session, { headers }) : new Response(null, { status: 401, headers });
            }
            if (!authorized(bearer)) {
                return new Response(null, { status: 401, headers });
            }
            if (path === '/v1/chats' || path === '/v1/file' || path === '/v1/search' || path === '/v1/diff' || path === '/v1/recovery') {
                clearTimeout(shutdown);
                requests++;
                try {
                    if (path === '/v1/file') return await workspace.file(req, searchParams, headers);
                    if (path === '/v1/recovery') return await recovery(root, req, searchParams, headers, operation);
                    if (path === '/v1/diff') {
                        if (req.method !== 'POST') return new Response(null, { status: 405, headers });
                        const input: unknown = await req.json().catch(() => null);
                        if (!diff(input)) return new Response(null, { status: 400, headers });
                        return Response.json(compare(input), { headers });
                    }
                    if (req.method === 'POST' && Number(req.headers.get('content-length') ?? Infinity) > 512 * 1024) {
                        return new Response(null, { status: 413, headers });
                    }
                    if (path === '/v1/search') {
                        if (req.method !== 'POST') return new Response(null, { status: 405, headers });
                        const query: unknown = await req.json().catch(() => null);
                        if (!operation(query) || query.op !== 'search') {
                            return Response.json({ error: 'Invalid search.' }, { status: 400, headers });
                        }
                        return Response.json(await workspace.handle(query, req.signal), { headers });
                    }
                    server.timeout(req, 0);
                    chats ??= createChats(root, terminals);
                    return await chats(req, headers);
                } finally {
                    requests--;
                    scheduleShutdown();
                }
            }
            if (path === '/v1/workspace') {
                const info: Workspace = {
                    name,
                    ...(searchParams.has('chats') && { chats: await openCodeMode(terminals) ? 'opencode' : 'storage' }),
                    editor: protocol.properties.workspace.properties.editor.default,
                    status: clients.size ? 'running' : 'idle',
                    ...(terminals && { terminal: true })
                };
                return Response.json(info, { headers });
            }
            return new Response(null, { status: 404, headers });
        },
        websocket: {
            maxPayloadLength: 24 * 1024 * 1024,
            backpressureLimit: 24 * 1024 * 1024,
            open(client) {
                client.data.deadline = setTimeout(() => client.close(1008), 5000);
            },
            message(client, raw) {
                try {
                    const value: unknown = JSON.parse(raw.toString());
                    if (!clients.has(client)) {
                        if (
                            credentials(value) &&
                            authorized(value.token) &&
                            value.workspace === name &&
                            (client.data.terminal || !value.command)
                        ) {
                            const { session: id, resume = false, command, cwd } = value;
                            if ((!client.data.terminal && (id || resume)) || (resume && (!id || command)) || (cwd !== undefined && !command)) {
                                client.close(1008);
                                return;
                            }
                            clearTimeout(client.data.deadline);
                            if (admission) {
                                client.data.deadline = setTimeout(() => client.close(4003), admission.remaining(value.token));
                            }
                            if (client.data.terminal) {
                                client.data.persistent = !!id;
                                client.data.pty = processes.attach(client, id ?? crypto.randomUUID(), resume, command, cwd);
                                if (!client.data.pty) return;
                            }
                            clearTimeout(shutdown);
                            clients.add(client);
                            if (!client.data.terminal) void send(client, { op: 'list', path: '' });
                            return;
                        }
                    } else if (client.data.terminal) {
                        const terminal = client.data.pty;
                        if (terminal && terminalInput(value)) {
                            if ('input' in value) terminal.write(value.input);
                            else terminal.resize(value.columns, value.rows);
                            return;
                        }
                    } else if (!client.data.pending && operation(value) && value.op !== 'search') {
                        void send(client, value);
                        return;
                    }
                } catch {
                    client.close(1011, 'Workspace request failed');
                    return;
                }
                client.close(1008, clients.has(client) ? 'Invalid workspace request' : 'Invalid credentials or workspace');
            },
            close(client, code) {
                clearTimeout(client.data.deadline);
                if (client.data.terminal) processes.detach(client, !client.data.persistent || code === 4001);
                if (clients.delete(client) && !clients.size) {
                    workspace.closeWatchers();
                    scheduleShutdown();
                }
            }
        }
    });
    function stop() {
        processes.stop();
        void server.stop(true);
        process.exit();
    }
    if (admission) return server.port!;
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
    scheduleShutdown();
    console.log(`VSWork API ${server.url}`);
    if (!Bun.env.VSWORK_TOKEN) {
        console.log(`Open ${origin}/ and choose Connect to Server.`);
        console.log(`Session token: ${token}`);
    }
}
