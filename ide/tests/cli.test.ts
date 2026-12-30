import { expect, test } from 'bun:test';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('CLI serves isolated agent sessions, restores chat across restarts and probes health', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vswork-cli-'));
    const root = join(dir, 'repo');
    mkdirSync(root);
    const cli = [process.execPath, join(import.meta.dir, '../src/server.ts')];
    const headers = { Authorization: 'Bearer test' };
    const env: NodeJS.ProcessEnv = { PATH: `${dir}:${Bun.env.PATH}`, XDG_STATE_HOME: dir, VSWORK_TOKEN: 'test' };
    const id = crypto.randomUUID();
    let server: Bun.Subprocess | undefined;
    async function start(...flags: string[]) {
        const child = Bun.spawn([...cli, 'serve', root, '--port', '0', ...flags], { env, stdout: 'pipe' });
        server = child;
        const output = await child.stdout.getReader().read();
        return new URL(new TextDecoder().decode(output.value).trim().split(' ').at(-1)!);
    }
    try {
        await Bun.$`git init -q ${root}`.quiet();
        await Bun.$`git -C ${root} -c user.name=Test -c user.email=test@example.org commit --allow-empty -qm initial`.quiet();
        const command = join(dir, 'opencode');
        writeFileSync(command, `#!/bin/sh
set -eu
test -z "\${VSWORK_TOKEN:-}"
if [ "$1" = service ] && [ "$2" = status ]; then
    if [ -e "$XDG_STATE_HOME/running" ]; then echo http://127.0.0.1:49374; else echo stopped; fi
    exit 0
fi
test "$1" = run
shift
if [ -e "$XDG_STATE_HOME/running" ]; then
    test "$1" = --format
else
    test "$1" = --standalone
    shift
fi
test "$3" = --session
echo "$4" >> sessions
cat >> prompts
echo '{"type":"text","part":{"text":"done"}}'
`);
        chmodSync(command, 0o700);
        const url = await start();
        const discover = async (url: URL) => (await fetch(new URL('v1/workspace?chats', url), { headers })).json();
        expect(await discover(url)).toMatchObject({ chats: 'storage' });
        writeFileSync(join(dir, 'running'), '');
        expect(await discover(url)).toMatchObject({ chats: 'opencode' });
        const health = Bun.spawn([...cli, 'health', '-p', url.port], { stdout: 'pipe' });
        expect(await new Response(health.stdout).json()).toEqual({ status: 'ok' });
        const ask = (url: URL, revision: number) => fetch(new URL('v1/chats', url), {
            method: 'POST', headers, body: JSON.stringify({ id, revision, action: 'agent', text: '--help' })
        });
        expect(await (await ask(url, 0)).json()).toMatchObject({ messages: ['--help', { answer: 'done' }] });
        server!.kill();
        await server!.exited;
        rmSync(join(dir, 'running'));
        const next = await start('--opencode');
        expect(await (await ask(next, 2)).json()).toMatchObject({
            messages: ['--help', { answer: 'done' }, '--help', { answer: 'done' }]
        });
        const trees = (await Bun.$`git -C ${root} worktree list --porcelain`.text()).split('\n').filter(l => l.startsWith('worktree '));
        expect(trees).toHaveLength(2);
        const cwd = trees[1].slice(9);
        expect(readFileSync(join(cwd, 'prompts'), 'utf8')).toBe('--help--help');
        const sessions = readFileSync(join(cwd, 'sessions'), 'utf8').trim().split('\n');
        expect(sessions).toEqual([expect.stringMatching(/^ses_/), sessions[0]]);
        expect(await Bun.$`git -C ${root} status --porcelain`.text()).toBe('');
        server!.kill();
        await server!.exited;
        writeFileSync(join(dir, 'running'), '');
        env.VSWORK_OPENCODE = '0';
        const disabled = await start();
        expect(await discover(disabled)).toMatchObject({ chats: 'storage' });
        expect((await ask(disabled, 4)).status).toBe(403);
    } finally {
        server?.kill();
        await server?.exited;
        rmSync(dir, { recursive: true, force: true });
    }
});
