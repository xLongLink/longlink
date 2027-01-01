import { lstatSync, mkdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import type { Operation } from './protocol';
import { createWorkspace } from './workspace';

export async function recovery(
    root: string,
    req: Request,
    params: URLSearchParams,
    headers: Record<string, string>,
    validate: (value: unknown) => value is Operation
) {
    const client = params.get('client');
    const invalid = () => new Response(null, { status: 400, headers });
    if (!client || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(client)) return invalid();
    const state = Bun.env.XDG_STATE_HOME || join(homedir(), '.local/state');
    let directory = state;
    for (const segment of ['vswork', Bun.SHA256.hash(root, 'hex'), 'recovery', client]) {
        directory = join(directory, segment);
        mkdirSync(directory, { recursive: true, mode: 0o700 });
        if (!lstatSync(directory).isDirectory()) return invalid();
    }
    const store = createWorkspace(directory);
    if (req.method !== 'POST') {
        if (params.has('filmMedia') || params.has('import')) return invalid();
        return store.file(req, params, headers);
    }
    const message: unknown = await req.json().catch(() => null);
    if (!validate(message)) return invalid();
    switch (message.op) {
        case 'delete':
            if (!message.path) {
                rmSync(directory, { recursive: true, force: true });
                return Response.json({ ok: true }, { headers });
            }
            break;
        case 'stat':
        case 'list':
        case 'mkdir':
            break;
        default:
            return invalid();
    }
    const reply = await store.handle(message);
    return Response.json(reply, { status: 'error' in reply ? 400 : 200, headers });
}
