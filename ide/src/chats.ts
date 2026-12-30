import { Database } from 'bun:sqlite';
import { mkdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import Ajv from 'ajv';
import protocol from '../protocol.json';
import type { ChatRequest, WorkspaceChat } from './protocol';

const ajv = new Ajv();
const valid = ajv.compile<ChatRequest>(protocol.properties.chatRequest);
const isChat = ajv.compile<WorkspaceChat>(protocol.properties.chat);

export async function openCodeMode(terminals: boolean) {
    if (!terminals || Bun.env.VSWORK_OPENCODE === '0' || !Bun.which('opencode')) return;
    const { VSWORK_TOKEN, ...env } = Bun.env;
    try {
        const status = Bun.spawn(['opencode', 'service', 'status'], {
            env, stdin: 'ignore', stdout: 'pipe', stderr: 'ignore', timeout: 3000
        });
        const address = (await new Response(status.stdout).text()).trim();
        if (await status.exited === 0 && /^https?:\/\/\S+$/.test(address)) return 'shared';
    } catch {
        // A missing or unavailable service must not prevent opening a workspace.
    }
    if (Bun.env.VSWORK_OPENCODE === '1') return 'standalone';
}

function decode(row: { data: string }) {
    const chat: unknown = JSON.parse(row.data);
    if (!isChat(chat)) throw new Error('Invalid saved chat.');
    return chat;
}

async function worktree(root: string, directory: string, task: string, create: boolean) {
    const cwd = join(directory, task);
    const branch = `vswork/${task}`;
    const { VSWORK_TOKEN, ...env } = Bun.env;
    const git = async (folder: string, ...args: string[]) => {
        const child = Bun.spawn(['git', ...args], {
            cwd: folder, env, stdout: 'pipe', stderr: 'ignore', timeout: 60000
        });
        const output = await new Response(child.stdout).text();
        if (await child.exited) throw new Error('Git worktree unavailable.');
        return output.trim();
    };
    if (create) {
        if (await git(root, 'rev-parse', '--show-toplevel') !== root) throw new Error('Expected Git root.');
        await git(root, 'worktree', 'add', '-b', branch, cwd, 'HEAD');
    }
    if (realpathSync(cwd) !== cwd || await git(cwd, 'branch', '--show-current') !== branch) {
        throw new Error('Worktree changed.');
    }
    return cwd;
}

async function agent(cwd: string, task: string, message: string, mode: 'shared' | 'standalone') {
    const { VSWORK_TOKEN, ...env } = Bun.env;
    // The CLI authenticates to its managed service automatically. Passing its URL bypasses that discovery.
    const flags = mode === 'shared' ? [] : ['--standalone'];
    const child = Bun.spawn(['opencode', 'run', ...flags, '--format', 'json', '--session', `ses_${task}`], {
        cwd, env, stdin: new Blob([message]), stdout: 'pipe', stderr: 'ignore', timeout: 600000
    });
    const answers: string[] = [];
    const decoder = new TextDecoder();
    let buffer = '';
    let bytes = 0;
    function accept(line: string) {
        if (!line) return;
        const event: unknown = JSON.parse(line);
        if (!event || typeof event !== 'object' || !('type' in event)) return;
        if (event.type === 'error') throw new Error('OpenCode failed.');
        if (event.type !== 'text' || !('part' in event)) return;
        const part = event.part;
        if (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string') answers.push(part.text);
    }
    try {
        for await (const chunk of child.stdout) {
            bytes += chunk.length;
            if (bytes > 16 * 1024 * 1024) throw new Error('OpenCode output limit exceeded.');
            const lines = (buffer + decoder.decode(chunk, { stream: true })).split('\n');
            buffer = lines.pop()!;
            lines.forEach(accept);
        }
        accept(buffer + decoder.decode());
        if (await child.exited || !answers.length) throw new Error('No response.');
    } finally {
        if (child.exitCode === null) child.kill();
    }
    return answers.join('\n\n');
}

export function createChats(root: string, terminals: boolean) {
    const directory = join(Bun.env.XDG_STATE_HOME || join(homedir(), '.local/state'), 'vswork', Bun.SHA256.hash(root, 'hex'));
    mkdirSync(directory, { mode: 0o700, recursive: true });
    const db = new Database(join(directory, 'chats.sqlite'));
    db.run('CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY, data TEXT NOT NULL, task TEXT)');
    const read = db.query<{ data: string; task: string | null }, [string]>('SELECT data, task FROM chats WHERE id = ?');
    const busy = new Set<string>();

    return async (req: Request, headers: HeadersInit) => {
        const empty = (status: number) => new Response(null, { status, headers });
        if (req.method === 'GET') {
            const rows = db.query<{ data: string }, []>('SELECT data FROM chats ORDER BY rowid DESC').all();
            return Response.json(rows.map(decode), { headers });
        }
        if (req.method !== 'POST') return empty(405);
        const body: unknown = await req.json().catch(() => null);
        if (!valid(body)) return empty(400);
        const { id, action, revision, text } = body;
        if (action !== 'delete' && !text.trim()) return empty(400);
        const mode = action === 'agent' ? await openCodeMode(terminals) : undefined;
        if (action === 'agent' && !mode) return empty(403);
        const row = read.get(id);
        const chat: WorkspaceChat = row ? decode(row) : { id, revision: 0, title: '', messages: [] };
        if (busy.has(id) || chat.revision !== revision) return empty(409);
        if (action === 'delete') {
            const result = db.run('DELETE FROM chats WHERE id = ? AND data = ?', [id, row?.data ?? null]);
            return empty(result.changes ? 204 : 409);
        }
        let task = row?.task ?? null;
        let previous = row?.data;
        function save() {
            chat.revision++;
            const data = JSON.stringify(chat);
            const result = previous
                ? db.run('UPDATE chats SET data = ?, task = ? WHERE id = ? AND data = ?', [data, task, id, previous])
                : db.run('INSERT OR IGNORE INTO chats VALUES (?, ?, ?)', [id, data, task]);
            previous = data;
            return result.changes === 1;
        }
        if (action === 'rename') chat.title = text.trim();
        else chat.messages.push(text.trim());
        if (mode) {
            task ??= crypto.randomUUID().replaceAll('-', '').slice(0, 26);
            busy.add(id);
            try {
                const cwd = await worktree(root, directory, task, !row?.task);
                chat.branch = `vswork/${task}`;
                if (!save()) return empty(409);
                const answer = await agent(cwd, task, text, mode).catch(() =>
                    'OpenCode failed. Check the server’s OpenCode configuration and review the worktree before retrying.');
                chat.messages.push({ answer });
            } catch {
                return empty(502);
            } finally {
                busy.delete(id);
            }
        }
        if (!save()) return empty(409);
        return Response.json(chat, { headers });
    };
}
