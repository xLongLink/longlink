import { afterEach, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const token = crypto.randomUUID();
const sockets: WebSocket[] = [];
let dir: string;
let url: string;
let server: Bun.Subprocess;

async function start(lifecycle = 'persistent', terminal?: '0' | '1', gridcraft?: string) {
    dir = mkdtempSync(join(import.meta.dir, 'fixture-'));
    mkdirSync(join(dir, 'project'));
    writeFileSync(join(dir, 'project/note.txt'), 'original');
    const command = Bun.env.IDE_BIN ? [Bun.env.IDE_BIN] : [process.execPath, join(import.meta.dir, '../src/server.ts')];
    const child = Bun.spawn([...command, join(dir, 'project')], {
        env: {
            PATH: Bun.env.PATH,
            TMPDIR: dir,
            XDG_STATE_HOME: dir,
            PORT: '0',
            VSWORK_TOKEN: token,
            VSWORK_GRIDCRAFT: gridcraft,
            VSWORK_CADCRAFT: gridcraft,
            IDLE_MS: '300',
            LIFECYCLE: lifecycle,
            VSWORK_TERMINAL: terminal
        },
        stdout: 'pipe'
    });
    server = child;
    const { value } = await child.stdout.getReader().read();
    url = new TextDecoder().decode(value).trim().split(' ').at(-1)!;
}

afterEach(async () => {
    for (const socket of sockets.splice(0)) {
        socket.close();
    }
    server.kill();
    await server.exited;
    rmSync(dir, { recursive: true, force: true });
});

async function connect(channel = 'workspace') {
    const ws = new WebSocket(url.replace('http:', 'ws:') + 'v1/' + channel);
    sockets.push(ws);
    await new Promise<void>((resolve, reject) => {
        ws.onopen = () => resolve();
        ws.onerror = reject;
    });
    return ws;
}

function send(ws: WebSocket, data: object) {
    return new Promise<unknown>((resolve, reject) => {
        ws.onmessage = (event) => {
            const value: unknown = JSON.parse(String(event.data));
            if (value && typeof value === 'object' && !('changed' in value)) {
                resolve(value);
            }
        };
        ws.onclose = () => reject(new Error('closed'));
        ws.send(JSON.stringify(data));
    });
}

async function open() {
    const ws = await connect();
    expect(await send(ws, { token, workspace: 'project' })).toMatchObject({
        entries: [{ name: 'note.txt', directory: false }]
    });
    return ws;
}

function file(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    return fetch(`${url}v1/file?path=${encodeURIComponent(path)}`, { ...init, headers });
}

function put(path: string, body: BodyInit, create: boolean, overwrite: boolean, revision?: string) {
    const headers = new Headers({ Authorization: `Bearer ${token}` });
    if (revision) headers.set('If-Match', revision);
    const params = new URLSearchParams({ path, create: String(create), overwrite: String(overwrite) });
    return fetch(`${url}v1/file?${params}`, { method: 'PUT', headers, body });
}

async function state(query = '') {
    const response = await fetch(url + 'v1/workspace' + query, { headers: { Authorization: `Bearer ${token}` } });
    const result: unknown = await response.json();
    return result;
}

test('refresh restores nested watches and distinguishes missing from empty directories', async () => {
    await start();
    const ws = await open();
    const root = join(dir, 'project');
    mkdirSync(join(root, 'nested/empty'), { recursive: true });
    const refresh = {
        op: 'refresh', listed: ['nested', 'missing', 'nested/empty', 'note.txt'],
        known: ['nested', 'missing', 'nested/old', 'note.txt'], read: []
    };
    expect(await send(ws, refresh)).toEqual({
        added: ['nested/empty'], deleted: ['missing', 'nested/old'], updated: ['note.txt'], replaced: ['note.txt']
    });
    expect(await send(ws, { ...refresh, listed: ['../'] })).toHaveProperty('error');
    const changed = new Promise<unknown>((resolve) => {
        ws.onmessage = (event) => {
            const notice: unknown = JSON.parse(String(event.data));
            if (notice && typeof notice === 'object' && 'changed' in notice && notice.changed === 'nested/empty/new.txt') {
                resolve(notice);
            }
        };
    });
    writeFileSync(join(root, 'nested/empty/new.txt'), 'new');
    expect(await changed).toMatchObject({ kind: 'added' });
});

test('a renamed tree keeps reporting changes under its new path', async () => {
    await start();
    const ws = await open();
    const root = join(dir, 'project');
    mkdirSync(join(root, 'before/nested'), { recursive: true });
    mkdirSync(join(root, 'before-other'));
    await send(ws, { op: 'list', path: 'before/nested' });
    await send(ws, { op: 'list', path: 'before-other' });
    expect(await send(ws, { op: 'rename', path: 'before', to: 'after' })).toEqual({ ok: true });
    const paths = new Set<string>();
    const received = new Promise<void>((resolve) => {
        ws.onmessage = (event) => {
            const value: unknown = JSON.parse(String(event.data));
            if (value && typeof value === 'object' && 'changed' in value && typeof value.changed === 'string') {
                paths.add(value.changed);
                if (paths.has('after/nested/a.txt') && paths.has('before-other/b.txt')) resolve();
            }
        };
    });
    writeFileSync(join(root, 'after/nested/a.txt'), 'one');
    writeFileSync(join(root, 'before-other/b.txt'), 'two');
    await received;
    expect(paths.has('before/nested/a.txt')).toBe(false);
});

test('rejects mixed operation fields and unavailable capabilities before dispatch', async () => {
    await start('persistent', '0');
    for (const request of [
        { op: 'delete', path: 'note.txt', to: 'other' },
        { op: 'search', path: '', regex: 'true' },
        { op: 'stage', path: 'note.txt' },
        { op: 'git', action: 'history', path: '' },
        { op: 'importSpreadsheet', path: 'note.txt' }
    ]) {
        await expect(send(await open(), request)).rejects.toThrow('closed');
    }
    expect(readFileSync(join(dir, 'project/note.txt'), 'utf8')).toBe('original');
});

test('binary transfers require authentication and protect changes by external tools', async () => {
    await start();
    const path = 'note.txt';
    expect((await fetch(url + 'v1/file?path=note.txt')).status).toBe(401);
    expect((await file(path, { headers: { Origin: 'https://untrusted.example' } })).status).toBe(403);
    const read = await file(path);
    expect(read.headers.get('Access-Control-Expose-Headers')).toContain('ETag');
    expect(await read.text()).toBe('original');
    const revision = read.headers.get('etag')!;
    writeFileSync(join(dir, 'project', path), 'external');
    expect((await put(path, 'a', false, true, revision)).status).toBe(412);
    expect(readFileSync(join(dir, 'project', path), 'utf8')).toBe('external');
});

test('film projects resolve unique sibling videos and respect the restored draft', async () => {
    await start();
    const folder = join(dir, 'project/video');
    mkdirSync(folder);
    writeFileSync(join(folder, 'one.MP4'), 'clip');
    writeFileSync(join(folder, 'two.mov'), 'clip');
    writeFileSync(join(folder, 'note.txt'), 'note');
    symlinkSync('one.MP4', join(folder, 'alias.mp4'));
    const film = (...paths: string[]) => JSON.stringify({
        project: { items: paths.map(path => ({ kind: { Media: { media: { File: { path } } } } })) }
    });
    writeFileSync(join(folder, 'test.fcproj'), film('/one.MP4', '/one.MP4', '/alias.mp4', '/missing.mov', '/note.txt', '/../two.mov'));
    const endpoint = url + 'v1/file?path=video/test.fcproj&filmMedia';
    const headers = { Authorization: `Bearer ${token}` };

    const draft = await fetch(endpoint, { method: 'POST', headers, body: Buffer.from(film('/two.mov')) });
    const saved = await fetch(endpoint, { headers });

    expect(await saved.json()).toEqual({ clips: ['one.MP4'] });
    expect(await draft.json()).toEqual({ clips: ['two.mov'] });
    expect((await fetch(endpoint, { headers: { ...headers, 'If-Match': '"stale"' } })).status).toBe(412);
    expect((await fetch(endpoint, { method: 'POST', headers, body: 'bad' })).status).toBe(422);
});

test('recovery survives separate requests without sharing drafts or saving project files', async () => {
    await start();
    const headers = { Authorization: `Bearer ${token}` };
    const endpoint = url + 'v1/recovery?client=' + crypto.randomUUID();
    const file = endpoint + '&path=note.txt';
    const put = { method: 'PUT', headers, body: 'unsaved' };

    expect((await fetch(file + '&create=true&overwrite=true', put)).status).toBe(204);
    expect(await (await fetch(file, { headers })).text()).toBe('unsaved');
    expect((await fetch(file)).status).toBe(401);
    expect((await fetch(url + 'v1/recovery?client=' + crypto.randomUUID() + '&path=note.txt', { headers })).status).toBe(404);
    expect((await fetch(endpoint + '&path=../note.txt&create=true&overwrite=true', put)).status).toBe(400);
    expect((await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify({ op: 'packages', path: '' }) })).status).toBe(400);
    expect((await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify({ op: 'delete', path: '' }) })).ok).toBe(true);
    expect((await fetch(file, { headers })).status).toBe(404);
    expect(readFileSync(join(dir, 'project/note.txt'), 'utf8')).toBe('original');
});

test('ArtCraft imports convert isolated copies without altering the originals', async () => {
    const engine = join(import.meta.dir, 'gridcraft-fixture.sh');
    await start('persistent', '0', engine);
    const headers = { Authorization: `Bearer ${token}` };
    const csv = 'Item,Price\nTea,17\n';
    writeFileSync(join(dir, 'project/data.csv'), csv);
    const converted = await fetch(url + 'v1/file?path=data.csv&import', { headers });
    expect(await converted.text()).toBe('converted');
    expect(readFileSync(join(dir, 'project/data.csv'), 'utf8')).toBe(csv);
    writeFileSync(join(dir, 'project/plan.DWG'), 'drawing');
    const drawing = await fetch(url + 'v1/file?path=plan.DWG&import', { headers });
    expect(await drawing.text()).toBe('converted drawing');
    expect(readFileSync(join(dir, 'project/plan.DWG'), 'utf8')).toBe('drawing');
    expect((await fetch(url + 'v1/file?path=note.txt&import', { headers })).status).toBe(422);
});

test('rejects multiple roots instead of exposing another workspace', async () => {
    await start();
    const extra = Bun.spawn([process.execPath, join(import.meta.dir, '../src/server.ts'), dir, join(dir, 'project')], {
        env: { PORT: '0' },
        stderr: 'pipe',
        timeout: 2000
    });
    expect(await extra.exited).toBe(1);
    expect(await new Response(extra.stderr).text()).toContain('exactly one workspace');
});

test('discovery and opening require credentials and an allowed origin', async () => {
    await start('persistent', '0');
    expect((await fetch(url + 'v1/workspace')).status).toBe(401);
    expect(
        (
            await fetch(url + 'v1/workspace', {
                headers: { Origin: 'https://untrusted.example', Authorization: `Bearer ${token}` }
            })
        ).status
    ).toBe(403);
    await expect(send(await connect(), { token: 'wrong', workspace: 'project' })).rejects.toThrow('closed');
    await expect(send(await connect(), { token, workspace: 'unknown' })).rejects.toThrow('closed');
    await expect(connect('terminal')).rejects.toBeDefined();
    expect(await state()).toEqual({ name: 'project', status: 'idle', editor: 17 });
});

test('the hosted editor can connect to the local workspace with a token', async () => {
    await start();
    const origin = 'https://www.longlink.dev';
    const endpoint = url + 'v1/workspace';
    const preflight = await fetch(endpoint, {
        method: 'OPTIONS',
        headers: { Origin: origin, 'Access-Control-Request-Private-Network': 'true' }
    });
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe(origin);
    expect(preflight.headers.get('Access-Control-Allow-Private-Network')).toBe('true');
    expect((await fetch(endpoint, { headers: { Origin: origin } })).status).toBe(401);
    const response = await fetch(endpoint, { headers: { Origin: origin, Authorization: `Bearer ${token}` } });
    expect(await response.json()).toMatchObject({ name: 'project' });
});

test('the IDE enforces create, overwrite and stale revision policy in one operation', async () => {
    await start();
    const file = join(dir, 'project/report');
    expect((await put('report', 'a', false, true)).status).toBe(404);
    const create = await put('report', 'a', true, false);
    expect(create.status).toBe(204);
    const revision = create.headers.get('etag')!;
    expect((await put('report', 'a', true, false)).status).toBe(409);
    expect((await put('report', 'b', false, true, revision)).status).toBe(204);
    expect(readFileSync(file, 'utf8')).toBe('b');
    expect((await put('report', 'a', false, true, revision)).status).toBe(412);
    expect(readFileSync(file, 'utf8')).toBe('b');
    rmSync(file);
    expect((await put('report', 'a', true, true, revision)).status).toBe(404);
    expect((await put('report', 'a', true, true)).status).toBe(204);
    expect(readFileSync(file, 'utf8')).toBe('a');
});

test('binary file operations preserve bytes and never replace a conflicting destination', async () => {
    await start();
    const ws = await open();
    const path = 'docs/book.xlsx';
    const data = Uint8Array.of(0, 1, 254, 255);
    expect(await send(ws, { op: 'mkdir', path: 'docs' })).toEqual({ ok: true });
    expect((await put(path, data, true, false)).status).toBe(204);
    expect((await put(path, '', true, false)).status).toBe(409);
    expect(await (await file(path)).bytes()).toEqual(data);
    expect(await send(ws, { op: 'stat', path })).toMatchObject({ directory: false, size: 4 });
    expect(await send(ws, { op: 'rename', path, to: 'note.txt' })).toHaveProperty('error');
    expect(await send(ws, { op: 'rename', path, to: 'book.xlsx' })).toEqual({ ok: true });
    expect(readFileSync(join(dir, 'project/book.xlsx'))).toEqual(Buffer.from([0, 1, 254, 255]));
    expect(await send(ws, { op: 'delete', path: '' })).toHaveProperty('error');
    expect(await send(ws, { op: 'delete', path: 'book.xlsx' })).toEqual({ ok: true });
    expect(await send(ws, { op: 'stat', path: 'book.xlsx' })).toMatchObject({ code: 'ENOENT' });
});

test('watch notifications reach another client without a request', async () => {
    await start();
    const ws = await open();
    const notice = new Promise<unknown>((resolve) => {
        ws.onmessage = (event: MessageEvent<string>) => resolve(JSON.parse(event.data));
    });
    writeFileSync(join(dir, 'project/new.txt'), 'changed');
    expect(await notice).toMatchObject({ changed: 'new.txt', kind: 'added' });
});

test.skipIf(process.platform === 'win32')(
    'stages and unstages a literal path without changing file contents',
    async () => {
        await start();
        const ws = await open();
        const cwd = join(dir, 'project');
        const git = (...args: string[]) => Bun.spawnSync(['git', ...args], { cwd }).stdout.toString();
        git('init', '-q');
        const path = '[notes] file.txt';
        writeFileSync(join(cwd, path), 'draft');
        const status = await send(ws, { op: 'git', action: 'stage', path });
        expect(status).toMatchObject({ files: expect.arrayContaining([expect.objectContaining({ path, staged: true, state: 'A' })]) });
        expect(git('ls-files')).toBe(path + '\n');
        expect(await send(ws, { op: 'git', action: 'unstage', path })).toMatchObject({
            files: expect.arrayContaining([expect.objectContaining({ path, staged: false })])
        });
        expect(git('ls-files')).toBe('');
        expect(readFileSync(join(cwd, path), 'utf8')).toBe('draft');
    }
);

async function repository() {
    await start();
    const ws = await open();
    const cwd = join(dir, 'project');
    const git = (...args: string[]) => {
        const result = Bun.spawnSync(['git', ...args], { cwd });
        if (!result.success) throw new Error(result.stderr.toString());
        return result.stdout.toString().trim();
    };
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'Tester');
    git('config', 'user.email', 'test@example.com');
    git('add', 'note.txt');
    git('commit', '-qm', 'Original');
    const run = (action: string, value?: string, path = '') => send(ws, { op: 'git', action, path, value });
    return { ws, cwd, git, run, note: join(cwd, 'note.txt') };
}

test('branch choices omit HEAD and do not include working tree status', async () => {
    const { git, run, note } = await repository();
    git('branch', 'topic/one');
    git('branch', 'topic/two');
    writeFileSync(note, 'dirty');
    expect(await run('branchChoices')).toEqual({ output: 'topic/one\ntopic/two' });
    git('switch', '-q', 'topic/one');
    expect(await run('branchChoices')).toEqual({ output: 'main\ntopic/two' });
    expect(await run('status')).toMatchObject({ files: [{ path: 'note.txt', staged: false, state: 'M' }] });
});

test('history omits unrelated working changes', async () => {
    const { run, note } = await repository();
    writeFileSync(note, 'draft');
    expect(await run('history')).toEqual({ output: expect.stringContaining('Original') });
});

test('grouped status counts paths once and selects both comparisons for a partially staged file', async () => {
    const { run, cwd, note } = await repository();
    writeFileSync(note, 'staged\n');
    await run('stage', undefined, 'note.txt');
    writeFileSync(note, 'working\n');
    writeFileSync(join(cwd, 'new.txt'), 'new');

    const status = await run('status');

    expect(status).toMatchObject({ count: 2, files: expect.arrayContaining([
        { path: 'note.txt', staged: true, state: 'M', original: 'head', modified: 'index' },
        { path: 'note.txt', staged: false, state: 'M', original: 'index', modified: 'working' },
        { path: 'new.txt', staged: false, state: '?', original: 'empty', modified: 'working' }
    ]) });
});

test('compares the index and worktree separately and commits only staged content', async () => {
    const { cwd, git, run, note } = await repository();
    writeFileSync(note, 'staged\n');
    git('add', 'note.txt');
    writeFileSync(note, 'working\n');
    expect(await run('head', undefined, 'note.txt')).toMatchObject({ output: 'original' });
    expect(await run('index', undefined, 'note.txt')).toMatchObject({ output: 'staged\n' });
    expect(await run('staged', undefined, 'note.txt')).toMatchObject({ output: expect.stringContaining('+staged') });
    expect(await run('diff', undefined, 'note.txt')).toMatchObject({
        output: expect.stringContaining('-staged\n+working')
    });
    expect(await run('commit', 'Update note')).toMatchObject({ branch: 'main' });
    expect(git('show', 'HEAD:note.txt')).toBe('staged');
    expect(readFileSync(note, 'utf8')).toBe('working\n');
    await run('discard', undefined, 'note.txt');
    expect(readFileSync(note, 'utf8')).toBe('staged\n');
    expect(await run('history', undefined, 'note.txt')).toMatchObject({
        output: expect.stringContaining('Update note')
    });
    expect(await run('blame', undefined, 'note.txt')).toMatchObject({ output: expect.stringContaining('Tester') });
    writeFileSync(join(cwd, 'new.txt'), 'new file');
    expect(await run('diff', undefined, 'new.txt')).toMatchObject({ output: expect.stringContaining('+new file') });
    expect(await run('discard', undefined, 'new.txt')).toHaveProperty('error');
    expect(await run('discard', undefined, '../outside')).toHaveProperty('error');
    expect(await run('discard', undefined, '')).toHaveProperty('error');
    expect(await run('create', '--detach')).toHaveProperty('error');
});

test('merges local branches and leaves conflict resolution for review before staging', async () => {
    const { git, run, note } = await repository();
    expect(await run('create', 'topic')).toMatchObject({ branch: 'topic' });
    writeFileSync(note, 'topic\n');
    git('commit', '-qam', 'Incoming');
    expect(await run('switch', 'main')).toMatchObject({ branch: 'main' });
    expect(await run('deleteBranch', 'topic')).toHaveProperty('error');
    writeFileSync(note, 'main\n');
    git('commit', '-qam', 'Current');
    expect(await run('merge', 'topic')).toHaveProperty('error');
    expect(await run('status')).toMatchObject({
        count: 1, files: [{ path: 'note.txt', staged: false, state: 'U' }]
    });
    expect(git('status', '--porcelain')).toBe('UU note.txt');
    await run('ours', undefined, 'note.txt');
    expect(readFileSync(note, 'utf8')).toBe('main\n');
    await run('theirs', undefined, 'note.txt');
    expect(readFileSync(note, 'utf8')).toBe('topic\n');
    expect(git('status', '--porcelain')).toBe('UU note.txt');
    git('add', 'note.txt');
    await run('commit', 'Resolve');
    expect(git('rev-parse', 'HEAD^2')).toBe(git('rev-parse', 'topic'));
    await run('deleteBranch', 'topic');
    expect(git('branch', '--list', 'topic')).toBe('');
});

test('pushes to origin, fetches without editing files, and fast-forwards on pull', async () => {
    const { git, run, note } = await repository();
    const remote = join(dir, 'remote.git');
    git('init', '--bare', '-b', 'main', remote);
    git('remote', 'add', 'origin', remote);
    expect(await run('push')).toHaveProperty('files');
    expect(git('--git-dir', remote, 'rev-parse', 'main')).toBe(git('rev-parse', 'HEAD'));
    const other = join(dir, 'other');
    git('clone', remote, other);
    writeFileSync(join(other, 'note.txt'), 'upstream');
    git('-C', other, '-c', 'user.name=Other', '-c', 'user.email=other@example.com', 'commit', '-am', 'Update');
    git('-C', other, 'push');
    expect(await run('fetch')).toHaveProperty('files');
    expect(git('show', 'origin/main:note.txt')).toBe('upstream');
    expect(readFileSync(note, 'utf8')).toBe('original');
    expect(await run('pull')).toHaveProperty('files');
    expect(readFileSync(note, 'utf8')).toBe('upstream');
});

async function searchWorkspace(query: object) {
    const response = await fetch(url + 'v1/search', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify(query)
    });
    return response.json();
}

test('merge analysis reports unsaved conflict lines without the common ancestor in either side', async () => {
    await start();
    const ws = await open();
    const analyze = (source: string) => send(ws, {
        op: 'conflicts', markers: source.split(/\r?\n/).map((text, index) => ({ line: index + 1, text }))
    });
    const text = '\r\n<<<<<<< HEAD\r\nlocal\r\n||||||| base\r\nold\r\n=======\r\nremote\r\n>>>>>>> other';
    expect(await analyze(text)).toEqual({ conflicts: [{ start: 2, base: 4, separator: 6, end: 8 }] });
    expect(await analyze('<<<<<<<< ours\n========\nadded\n>>>>>>>> theirs'))
        .toEqual({ conflicts: [{ start: 1, separator: 2, end: 4 }] });
    for (const malformed of [
        '<<<<<<< a\n<<<<<<< b\n=======\n>>>>>>> c\n=======\n>>>>>>> d',
        '<<<<<<< a\n=======\n=======\n>>>>>>> b',
        '<<<<<<< a\n=======\n>>>>>>>> b',
        '<<<<<<< a\n======='
    ]) expect(await analyze(malformed)).toEqual({ conflicts: [] });
});

test('folder configuration reads JSONC together, skips symlinks and preserves disk revision checks', async () => {
    await start();
    const ws = await open();
    const request = { op: 'configuration', path: '.vscode' };
    expect(await send(ws, request)).toEqual({ configuration: {} });
    const folder = join(dir, 'project/.vscode');
    mkdirSync(folder);
    const text = '\uFEFF{ // folder override\n "editor.tabSize": 8, }';
    writeFileSync(join(folder, 'settings.json'), text);
    writeFileSync(join(folder, 'tasks.json'), '{"tasks":[{"label":"test"}]}');
    symlinkSync('settings.json', join(folder, 'launch.json'));
    const revision = (await file('.vscode/settings.json')).headers.get('etag')!.slice(1, -1);
    expect(await send(ws, request)).toEqual({ configuration: {
        settings: { values: { 'editor.tabSize': 8 }, revision },
        tasks: { values: { tasks: [{ label: 'test' }] }, revision: expect.any(String) }
    } });
    expect(await send(ws, { ...request, path: '../.vscode' })).toHaveProperty('error');
});

test('language detection uses the unsaved sample and declines short fragments', async () => {
    await start();
    const ws = await open();
    const sample = '#!/usr/bin/env python3\nimport sys\nimport os\n\ndef main():\n    print(sys.argv)\n\nif __name__ == "__main__":\n    main()\n';
    expect(await send(ws, { op: 'detect', sample })).toMatchObject({ result: ['py'] });
    expect(await send(ws, { op: 'detect', sample: 'x' })).toEqual({ result: [] });
});

test('document comparisons return UTF-16 offsets and can ignore indentation alone', async () => {
    await start();
    const endpoint = url + 'v1/diff';
    const compare = (original: string, modified: string, ignoreTrimWhitespace: boolean) => fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ original, modified, ignoreTrimWhitespace, computeMoves: false, maxComputationTimeMs: 100 })
    });
    expect((await fetch(endpoint, { method: 'POST' })).status).toBe(401);
    expect(await (await compare('🏡 old', '🏡 new', false)).json()).toMatchObject({ changes: [[3, 6, 3, 6]] });
    expect(await (await compare('  word', 'word', true)).json()).toMatchObject({ changes: [] });
    expect(await (await compare('  word', 'word', false)).json()).toMatchObject({ changes: [[0, 2, 0, 0]] });
    const prefix = 'a'.repeat(1048576) + '\n';
    expect(await (await compare(prefix + 'old', prefix + 'new', false)).json()).toMatchObject({
        changes: [[1048577, 1048580, 1048577, 1048580]]
    });
    expect((await compare('a'.repeat(16 * 1024 * 1024), '', false)).status).toBe(413);
});

test('notebook comparisons keep multiline cells intact across insertions and replacements', async () => {
    await start();
    const compare = (modified: unknown) => fetch(url + 'v1/diff', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ notebook: true, original: ['a\nb', 'middle', 'last'], modified })
    });

    const result = await compare(['first', 'a\nb', 'changed', 'last']);

    expect(await result.json()).toMatchObject({ quitEarly: false, changes: [[0, 0, 0, 1], [1, 2, 2, 3]] });
    expect((await compare([42])).status).toBe(400);
});

test('language requests isolate unsaved versions, apply edits and drop closed documents', async () => {
    await start();
    const first = await open();
    const second = await open();
    const query = { op: 'language', uri: 'vswork://local/project/note.txt', language: 'json', version: 1, action: 'validate' };
    expect(await send(first, { ...query, text: '{"value":}' })).toMatchObject({ result: expect.any(Array) });
    const update = { ...query, version: 2, base: 1, changes: [{ offset: 9, length: 0, text: '1' }] };
    expect(await send(second, update)).toMatchObject({ code: 'ESYNC' });
    expect(await send(first, update)).toEqual({ result: [] });
    expect(await send(first, update)).toMatchObject({ code: 'ESYNC' });
    expect(await send(first, { ...query, action: 'close' })).toEqual({ ok: true });
    expect(await send(first, { ...query, version: 2, base: 2 })).toMatchObject({ code: 'ESYNC' });
    expect(readFileSync(join(dir, 'project/note.txt'), 'utf8')).toBe('original');
});

test('language analysis respects JSON dialects and supplied schemas without loading external resources', async () => {
    await start();
    const ws = await open();
    const query = { op: 'language', uri: 'vswork://local/project/a.json', language: 'json', version: 1, action: 'validate' };
    const text = '// comment\n{"value":1,}';
    expect(await send(ws, { ...query, text })).toMatchObject({ result: expect.arrayContaining([expect.objectContaining({ severity: 1 })]) });
    expect(await send(ws, { ...query, language: 'jsonc', text })).toEqual({ result: [] });
    const schemas = [{ uri: 'schema://local/a', fileMatch: ['*.json'], content: '{"required":["title"]}' }];
    expect(await send(ws, { ...query, schemas, text: '{}' })).toMatchObject({
        result: [expect.objectContaining({ message: expect.stringContaining('title') })]
    });
    const association = { uri: schemas[0].uri, fileMatch: ['a.json'] };
    expect(await send(ws, { ...query, base: 1, schemas: [association] })).toMatchObject({
        result: [expect.objectContaining({ message: expect.stringContaining('title') })]
    });
    expect(await send(ws, { ...query, base: 1, schemas: [] })).toEqual({ result: [] });
});

test('the IDE analyzes embedded CSS, paired tags and SCSS definitions in source coordinates', async () => {
    await start();
    const ws = await open();
    const query = { op: 'language', uri: 'vswork://local/project/example', version: 1, language: 'html' };
    const position = { line: 1, character: 7 };
    const text = '<style>\np { col }\n</style>';
    expect(await send(ws, { ...query, action: 'complete', text, position })).toMatchObject({
        result: { items: expect.arrayContaining([expect.objectContaining({ label: 'color' })]) }
    });
    const range = { start: { line: 1, character: 11 }, end: { line: 1, character: 15 } };
    expect(await send(ws, { ...query, action: 'colors', text: '<style>\np { color: #f00 }\n</style>' })).toMatchObject({ result: [{ range }] });
    const color = { red: 0, green: 0, blue: 1, alpha: 1 };
    expect(await send(ws, { ...query, base: 1, action: 'presentations', range, color })).toMatchObject({
        result: expect.arrayContaining([expect.objectContaining({ label: '#0000ff' })])
    });
    expect(await send(ws, { ...query, language: 'handlebars', action: 'rename', name: 'article',
        position: { line: 0, character: 2 }, text: '<div>{{name}}</div>' })).toMatchObject({
        result: [{ newText: 'article' }, { newText: 'article' }]
    });
    expect(await send(ws, { ...query, language: 'scss', action: 'definition',
        position: { line: 1, character: 13 }, text: '$accent: red;\np { color: $accent }' })).toMatchObject({
        result: [{ uri: query.uri, range: { start: { line: 0, character: 0 } } }]
    });
});

test('package suggestions only expose top-level versions in the requested workspace folder', async () => {
    await start();
    const ws = await open();
    const folder = join(dir, 'project/app');
    mkdirSync(folder);
    const lock = join(folder, 'package-lock.json');
    const query = { op: 'packages', path: 'app' };
    writeFileSync(lock, JSON.stringify({ packages: {
        'node_modules/@org/lib': { version: '1.2.3', resolved: 'private' },
        'node_modules/@org/lib/node_modules/nested': { version: '2.0.0' },
        'node_modules/bad': { version: 42 }
    } }));
    expect(await send(ws, query)).toEqual({ packages: { '@org/lib': '1.2.3' } });
    writeFileSync(lock, JSON.stringify({ dependencies: { old: { version: '4.0.0' } } }));
    expect(await send(ws, query)).toEqual({ packages: { old: '4.0.0' } });
    rmSync(lock);
    symlinkSync(join(dir, 'project/note.txt'), lock);
    expect(await send(ws, query)).toHaveProperty('error');
});

test('workspace symbol search filters declarations by language and returns editor positions', async () => {
    await start();
    const source = '// class Mock\nexport async function MakePost() {}\n';
    writeFileSync(join(dir, 'project/module.ts'), source);
    writeFileSync(join(dir, 'project/example.txt'), source);
    expect(await searchWorkspace({ op: 'search', path: '', include: ['**/*.ts', '**/*.js'] })).toEqual({
        hits: [{ path: 'module.ts' }], limited: false
    });
    expect(await searchWorkspace({ op: 'search', path: '', symbols: 'mkp' })).toEqual({
        hits: [{ path: 'module.ts', text: 'MakePost', line: 1, start: 22, end: 30 }],
        limited: false
    });
});

test('chat history requires authentication and rejects stale edits and disabled agents', async () => {
    await start('persistent', '0');
    const address = url + 'v1/chats';
    const headers = { Authorization: `Bearer ${token}` };
    expect((await fetch(address)).status).toBe(401);
    const id = crypto.randomUUID();
    const change = (action: string, revision: number, text = '') =>
        fetch(address, { headers, method: 'POST', body: JSON.stringify({ id, action, revision, text }) });
    expect((await change('agent', 0, 'hello')).status).toBe(403);
    expect((await change('send', 0, 'hello')).status).toBe(200);
    expect((await change('delete', 0)).status).toBe(409);
    expect((await change('rename', 1, 'Greeting')).status).toBe(200);
    expect(await (await fetch(address, { headers })).json()).toEqual([
        { id, revision: 2, title: 'Greeting', messages: ['hello'] }
    ]);
    expect((await change('delete', 2)).status).toBe(204);
    expect(await (await fetch(address, { headers })).json()).toEqual([]);
});

test('search excludes directories before counting text matches and checking file existence', async () => {
    await start();
    const cwd = join(dir, 'project');
    mkdirSync(join(cwd, 'vendor'));
    writeFileSync(join(cwd, 'vendor/other.ts'), 'word '.repeat(10001));
    writeFileSync(join(cwd, 'app.TS'), 'word word');
    const query = { op: 'search', path: '', include: ['**/*.{js,ts}'], exclude: ['**/vendor'], ignoreGlobCase: true };

    const text = await searchWorkspace({ ...query, pattern: 'word', limit: 1 });
    const files = await searchWorkspace({ ...query, glob: 'app.*' });

    expect(text).toMatchObject({ limited: true, hits: [{ path: 'app.TS', start: 0, end: 4 }] });
    expect(files).toEqual({ limited: false, hits: [{ path: 'app.TS' }] });
    expect(await searchWorkspace({ ...query, limit: 0 })).toEqual({ limited: true, hits: [] });
    expect(await searchWorkspace({ ...query, limit: 0, ignoreGlobCase: false })).toEqual({ limited: false, hits: [] });
});

test('file search filters relative paths in order before returning results', async () => {
    await start();
    mkdirSync(join(dir, 'project/src'));
    writeFileSync(join(dir, 'project/src/İndex.ts'), '');
    writeFileSync(join(dir, 'project/src/exit.ts'), '');
    expect(await searchWorkspace({ op: 'search', path: '', fuzzy: 'SİX' })).toEqual({
        hits: [{ path: 'src/İndex.ts' }], limited: false
    });
});

test('search respects workspace boundaries and returns editor columns for Unicode', async () => {
    await start();
    writeFileSync(join(dir, 'project/note.txt'), 'one\n🏡 house\n');
    const search = { op: 'search', path: '', pattern: 'house' };
    expect(await searchWorkspace(search)).toMatchObject({ hits: [{ path: 'note.txt', line: 1, start: 3, end: 8 }] });
    expect(await searchWorkspace({ ...search, path: '..' })).toHaveProperty('error');
    expect(await searchWorkspace({ op: 'delete', path: 'note.txt' })).toHaveProperty('error');
    expect(await searchWorkspace({ ...search, regex: 'true' })).toHaveProperty('error');
});

test.skipIf(process.platform === 'win32')(
    'terminal is available by default, requires authentication and starts inside the selected project',
    async () => {
        await start();
        await expect(send(await connect('terminal'), { token: 'wrong', workspace: 'project' })).rejects.toThrow(
            'closed'
        );
        const ws = await connect('terminal');
        ws.binaryType = 'arraybuffer';
        const output = new Promise<void>((resolve) => {
            let text = '';
            ws.onmessage = (event) => {
                if (event.data instanceof ArrayBuffer) {
                    text += new TextDecoder().decode(event.data);
                }
                if (text.includes(join(dir, 'project'))) {
                    resolve();
                }
            };
        });
        ws.send(JSON.stringify({ token, workspace: 'project' }));
        ws.send(JSON.stringify({ columns: 120, rows: 24 }));
        ws.send(JSON.stringify({ input: 'pwd\r' }));
        await output;
        expect(await state()).toMatchObject({ status: 'running', terminal: true });
        const closed = new Promise<number>((resolve) => {
            ws.onclose = (event) => resolve(event.code);
        });
        ws.send(JSON.stringify({ columns: 1001, rows: 24 }));
        expect(await closed).toBe(1008);
    }
);

test.skipIf(process.platform === 'win32')(
    'task arguments stay separate and the process exit code reaches the client',
    async () => {
        await start('persistent', '1');
        mkdirSync(join(dir, 'project/sub'));
        symlinkSync(dir, join(dir, 'project/alias'));
        for (const cwd of ['../', '/tmp', 'alias', 'note.txt']) {
            const terminal = await connect('terminal');
            const closed = new Promise<number>(resolve => terminal.onclose = event => resolve(event.code));
            terminal.send(JSON.stringify({ token, workspace: 'project', cwd, command: ['/bin/true'] }));
            expect(await closed).toBe(1011);
        }
        const ws = await connect('terminal');
        ws.binaryType = 'arraybuffer';
        let output = '';
        ws.onmessage = (event) => {
            if (event.data instanceof ArrayBuffer) {
                output += new TextDecoder().decode(event.data);
            }
        };
        const exit = new Promise<string>((resolve) => {
            ws.onclose = (event) => resolve(event.reason);
        });
        ws.send(
            JSON.stringify({
                token,
                workspace: 'project',
                cwd: '/project/sub',
                command: ['/bin/sh', '-c', 'printf "%s" "$1"; touch ran; exit 7', 'task', 'one $two']
            })
        );
        expect(await exit).toBe('7');
        expect(output).toBe('one $two');
        expect(await Bun.file(join(dir, 'project/sub/ran')).exists()).toBe(true);
    }
);

function readUntil(ws: WebSocket, marker: string) {
    ws.binaryType = 'arraybuffer';
    return new Promise<string>((resolve, reject) => {
        let text = '';
        ws.onmessage = (event) => {
            text += new TextDecoder().decode(event.data);
            if (text.includes(marker)) resolve(text);
        };
        ws.onclose = (event) => reject(new Error(`Closed: ${event.code} ${event.reason}`));
    });
}

function disconnect(ws: WebSocket, code = 1000) {
    return new Promise<void>((resolve) => {
        ws.onclose = () => resolve();
        ws.close(code);
    });
}

test('keeps discovery compatible with strict clients until they request session support', async () => {
    await start();
    expect(await state()).toEqual({ name: 'project', status: 'idle', terminal: true, editor: 17 });
});

test('reattaches a detached task, replays output and preserves shell state without relaunching', async () => {
    await start();
    const control = await open();
    const session = crypto.randomUUID();
    const credentials = { token, workspace: 'project', session };
    const first = await connect('terminal');
    const ready = readUntil(first, 'READY');
    first.send(
        JSON.stringify({
            ...credentials,
            command: ['/bin/sh', '-c', 'echo start >> starts; echo READY; read line; echo "result:$line"; exit 7']
        })
    );
    await ready;
    await expect(send(await connect('terminal'), { ...credentials, resume: true })).rejects.toThrow('closed');
    await disconnect(first);
    const request = { op: 'processes', path: '' };
    expect(await send(control, request)).toMatchObject({
        processes: [{ id: session, attached: false, pid: expect.any(Number), rssKiB: expect.any(Number) }]
    });
    const second = await connect('terminal');
    const replay = readUntil(second, 'READY');
    second.send(JSON.stringify({ ...credentials, resume: true }));
    await replay;
    const result = readUntil(second, 'result:hello');
    second.send(JSON.stringify({ input: 'hello\r' }));
    await result;
    const exit = await new Promise<string>((resolve) => {
        second.onclose = (event) => resolve(event.reason);
    });
    expect(exit).toBe('7');
    expect(await send(control, { ...request, action: 'output', id: session })).toMatchObject({
        output: expect.stringContaining('result:hello'),
        processes: [{ exit: 7 }]
    });
    await expect(send(await connect('terminal'), { ...credentials, resume: true })).rejects.toThrow('closed');
    expect(readFileSync(join(dir, 'project/starts'), 'utf8')).toBe('start\n');
});

test('restarts and stops detached processes, and bounds retained output', async () => {
    await start();
    const control = await open();
    const id = crypto.randomUUID();
    const ws = await connect('terminal');
    const ready = readUntil(ws, 'END');
    ws.send(
        JSON.stringify({
            token,
            workspace: 'project',
            session: id,
            command: ['/bin/sh', '-c', 'echo start >> starts; head -c 150000 /dev/zero; echo END; read line']
        })
    );
    await ready;
    await disconnect(ws);
    const request = { op: 'processes', path: '', id };
    const history = await send(control, { ...request, action: 'output' });
    if (!history || typeof history !== 'object' || !('output' in history) || typeof history.output !== 'string')
        throw new Error('Missing history');
    expect(history.output.length).toBe(128 * 1024);
    expect(history.output).toEndWith('END\r\n');
    expect(await send(control, { ...request, action: 'restart' })).toMatchObject({
        processes: [{ id, attached: false }]
    });
    const next = await connect('terminal');
    const restarted = readUntil(next, 'END');
    next.send(JSON.stringify({ token, workspace: 'project', session: id, resume: true }));
    await restarted;
    expect(readFileSync(join(dir, 'project/starts'), 'utf8')).toBe('start\nstart\n');
    await disconnect(next);
    expect(await send(control, { ...request, action: 'stop' })).toMatchObject({
        processes: [{ exit: expect.any(Number) }]
    });
});

test('process management is unavailable when terminal access is disabled', async () => {
    await start('persistent', '0');
    await expect(send(await open(), { op: 'processes', path: '' })).rejects.toThrow('closed');
});

test('explicit termination ends a shell and detached shells do not block managed shutdown', async () => {
    await start('managed');
    const control = await open();
    const launch = async () => {
        const ws = await connect('terminal');
        const ready = readUntil(ws, 'READY');
        ws.send(
            JSON.stringify({
                token,
                workspace: 'project',
                session: crypto.randomUUID(),
                command: ['/bin/sh', '-c', 'echo READY; read line']
            })
        );
        await ready;
        return ws;
    };
    await disconnect(await launch(), 4001);
    await disconnect(await launch());
    expect(await send(control, { op: 'processes', path: '' })).toMatchObject({
        processes: [{ exit: expect.any(Number) }, { attached: false }]
    });
    await disconnect(control);
    expect(await server.exited).toBe(0);
});

test('two clients share updates, reject stale saves and reopen after an idle interval', async () => {
    await start('persistent', '0');
    const first = await open();
    const second = await open();
    const original = await file('note.txt');
    const revision = original.headers.get('etag')!;
    expect(await original.text()).toBe('original');
    expect((await put('note.txt', 'new text', false, true, revision)).status).toBe(204);
    expect((await put('note.txt', 'stale', false, true, revision)).status).toBe(412);
    expect(readFileSync(join(dir, 'project/note.txt'), 'utf8')).toBe('new text');
    first.close();
    await Bun.sleep(400);
    expect(await state()).toMatchObject({ name: 'project', status: 'running' });
    expect(await (await file('note.txt')).text()).toBe('new text');
    second.close();
    await Bun.sleep(40);
    expect(await state()).toMatchObject({ name: 'project', status: 'idle' });
    await Bun.sleep(400);
    expect(await state()).toMatchObject({ name: 'project', status: 'idle' });
    await open();
    expect(await (await file('note.txt')).text()).toBe('new text');
});

test('rejects traversal, symbolic links and oversized files', async () => {
    await start();
    writeFileSync(join(dir, 'private'), 'outside');
    symlinkSync(dir, join(dir, 'project/link'), 'junction');
    writeFileSync(join(dir, 'project/large'), Buffer.alloc(16 * 1024 * 1024 + 1));
    for (const path of ['../private', 'link/private', 'large']) {
        expect((await file(path)).ok).toBeFalse();
        expect((await put(path, 'changed', true, true)).ok).toBeFalse();
    }
});

test('managed API cancels shutdown on reconnect and exits after the final disconnect', async () => {
    await start('managed');
    (await open()).close();
    await Bun.sleep(80);
    const ws = await open();
    await Bun.sleep(400);
    expect((await fetch(url + 'v1/health')).ok).toBe(true);
    ws.close();
    expect(await server.exited).toBe(0);
});
