import { realpathSync } from 'node:fs';
import { basename } from 'node:path';

import Ajv from 'ajv';
import type { ServerWebSocket } from 'bun';

import protocol from '../protocol.json';
import { workspaceRoot } from './cli';
import { createChats, openCodeMode } from './chats';
import { createProcesses } from './processes';
import type { Credentials, Operation, TerminalInput, Workspace } from './protocol';
import { createWorkspace } from './workspace';

type Client = ServerWebSocket<{
    pending?: boolean;
    deadline?: Timer;
    terminal: boolean;
    pty?: Bun.Terminal;
    persistent?: boolean;
}>;
const root = await workspaceRoot(process.argv.slice(2));
const terminals = (Bun.env.VSWORK_TERMINAL ?? '1') === '1' && process.platform === 'linux';
const agent = Bun.env.VSWORK_OPENCODE === '1';
if (agent && !terminals) throw new Error('OpenCode requires terminal access on Linux.');
if (agent && !Bun.which('opencode')) throw new Error('Install OpenCode before enabling --opencode.');
let chats: ReturnType<typeof createChats> | undefined;
let requests = 0;
const gridcraft = Bun.env.VSWORK_GRIDCRAFT;
if (gridcraft) Bun.env.VSWORK_GRIDCRAFT = realpathSync(gridcraft);
const name = basename(root);
const processes = createProcesses(root);
const clients = new Set<Client>();
const workspace = createWorkspace(root, (change) => {
    for (const client of clients) {
        if (!client.data.terminal) client.send(JSON.stringify(change));
    }
});
const lifecycle = Bun.env.LIFECYCLE ?? 'persistent';
if (lifecycle !== 'managed' && lifecycle !== 'persistent') {
    throw new Error('LIFECYCLE must be managed or persistent.');
}
const managed = lifecycle === 'managed';
const idle = Number(Bun.env.IDLE_MS ?? (managed ? 30_000 : 1_800_000));
const token = Bun.env.VSWORK_TOKEN || crypto.randomUUID();
const origin = new URL(Bun.env.WEB_ORIGIN ?? 'https://www.longlink.dev').origin;
let shutdown: Timer | undefined;
if (!Number.isSafeInteger(idle) || idle < 1 || idle > 2147483647) throw new Error('Invalid IDLE_MS.');

function scheduleShutdown() {
    if (managed && !clients.size && !requests) shutdown = setTimeout(stop, idle);
}

async function send(client: Client, request: Operation) {
    client.data.pending = true;
    const reply = request.op === 'processes' ? await processes.handle(request) : await workspace.handle(request);
    client.data.pending = false;
    if (clients.has(client)) client.send(JSON.stringify(reply));
}

const ajv = new Ajv();
const credentials = ajv.compile<Credentials>(protocol.properties.credentials);
const terminalInput = ajv.compile<TerminalInput>(protocol.properties.terminal);
const request = ajv.compile<Operation>(protocol.properties.request);

function operation(value: unknown): value is Operation {
    if (!request(value)) return false;
    switch (value.op) {
        case 'processes':
            return terminals && (!value.action || !!value.id);
        case 'importSpreadsheet':
            return !!gridcraft;
        case 'git':
            return terminals && (!value.value || (value.value.length <= 16384 && !value.value.includes('\0')));
        case 'status':
        case 'stage':
        case 'unstage':
            return terminals;
        case 'search':
            if (value.symbols !== undefined) return value.fuzzy === undefined && value.pattern === undefined && !value.extensions;
            return value.fuzzy === undefined
                ? !value.pattern || value.pattern.length < 8192
                : value.pattern === undefined && value.fuzzy.length < 8192;
        default:
            return true;
    }
}

const server = Bun.serve<Client['data']>({
    hostname: '127.0.0.1',
    port: Number(Bun.env.PORT ?? 8787),
    maxRequestBodySize: 512 * 1024,
    async fetch(req, server) {
        const { pathname: path, searchParams } = new URL(req.url);
        const from = req.headers.get('origin');
        if (from && from !== origin) {
            return new Response(null, { status: 403 });
        }
        const headers = {
            'Access-Control-Allow-Origin': origin,
            'Access-Control-Allow-Headers': 'Authorization',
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
        if (req.headers.get('authorization') !== `Bearer ${token}`) {
            return new Response(null, { status: 401, headers });
        }
        if (path === '/v1/chats') {
            server.timeout(req, 0);
            chats ??= createChats(root, terminals);
            clearTimeout(shutdown);
            requests++;
            return chats(req, headers).finally(() => {
                requests--;
                scheduleShutdown();
            });
        }
        if (path === '/v1/workspace' || path === '/v1/workspaces') {
            const info: Workspace = {
                name,
                ...(searchParams.has('chats') && { chats: await openCodeMode(terminals) ? 'opencode' : 'storage' }),
                ...(searchParams.has('searchFilters') && { searchFilters: true }),
                ...(searchParams.has('searchGlobs') && { searchGlobs: true }),
                ...(searchParams.has('filmMedia') && { filmMedia: true }),
                ...(searchParams.has('compactReads') && { compactReads: true }),
                status: clients.size ? 'running' : 'idle',
                ...(terminals && { terminal: true }),
                ...(terminals && searchParams.has('branchChoices') && { branchChoices: true }),
                ...(terminals && searchParams.has('gitSnapshots') && { gitSnapshots: true }),
                ...(terminals && searchParams.has('gitStatus') && { gitStatus: true }),
                ...(terminals && searchParams.has('sessions') && { sessions: true }),
                ...(gridcraft && { gridcraft: true })
            };
            return Response.json(path === '/v1/workspaces' ? [info] : info, { headers });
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
                        value.token === token &&
                        value.workspace === name &&
                        (client.data.terminal || !value.command)
                    ) {
                        const { session: id, resume = false, command } = value;
                        if ((!client.data.terminal && (id || resume)) || (resume && (!id || command))) {
                            client.close(1008);
                            return;
                        }
                        clearTimeout(client.data.deadline);
                        if (client.data.terminal) {
                            client.data.persistent = !!id;
                            client.data.pty = processes.attach(client, id ?? crypto.randomUUID(), resume, command);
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
                } else if (!client.data.pending && operation(value)) {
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
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
scheduleShutdown();
console.log(`VSWork API ${server.url}`);
if (!Bun.env.VSWORK_TOKEN) {
    console.log(`Open ${origin}/editor/ and choose Connect to Server.`);
    console.log(`Session token: ${token}`);
}
