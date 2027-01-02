import { expect, spyOn, test } from 'bun:test';

import { Connection, openSocket } from '@/workbench/services/remote/browser/connection';
import { discover, endpoint, projectAccess } from '@/site/workspaces/discovery';

const credentials = { workspace: 'project', token: 'test' };

test('terminal authentication precedes the initial resize', async () => {
    const frames: unknown[] = [];
    const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch(req, server) {
            if (new URL(req.url).pathname === '/v1/terminal' && server.upgrade(req)) return;
            return new Response(null, { status: 404 });
        },
        websocket: {
            message(ws, raw) {
                frames.push(JSON.parse(raw.toString()));
                if (frames.length === 2) ws.close();
            }
        }
    });
    const socket = openSocket(server.url.origin, 'terminal', { ...credentials, command: ['pwd'] });
    try {
        socket.onopen = () => socket.send('{"columns":80,"rows":24}');
        await new Promise<void>((resolve) => { socket.onclose = () => resolve(); });
        expect(frames).toEqual([{ ...credentials, command: ['pwd'] }, { columns: 80, rows: 24 }]);
    } finally {
        socket.close();
        await server.stop(true);
    }
});

test('requires encrypted transport outside loopback', () => {
    expect(() => endpoint('http://workspace.example')).toThrow('HTTPS');
    expect(() => endpoint('https://workspace.example/subpath')).toThrow('origin');
    expect(endpoint('https://workspace.example/')).toBe('https://workspace.example');
    expect(endpoint('http://127.0.0.1:8787')).toBe('http://127.0.0.1:8787');
});

test('project access exchanges fresh tickets after the opening dialog closes', async () => {
    // Arrange
    const dialog = new AbortController();
    const project = { name: 'Draft', origin: 'https://workspace.example/' };
    using fetch = spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(Response.json('first'))
        .mockResolvedValueOnce(Response.json('secret'))
        .mockResolvedValueOnce(Response.json('second'))
        .mockResolvedValueOnce(Response.json('renewed'));

    // Act
    const { authorize } = projectAccess('desktop', project, 'alice');
    expect(fetch).not.toHaveBeenCalled();
    const initial = await authorize(dialog.signal);
    dialog.abort();
    const renewed = await authorize();

    // Assert
    expect([initial, renewed]).toEqual(['secret', 'renewed']);
    expect(fetch.mock.calls[0][1]?.signal).toBe(dialog.signal);
    const renewal = fetch.mock.calls[2][1]?.signal;
    expect(renewal?.aborted).toBe(false);
    expect(fetch.mock.calls[3][1]?.signal).toBe(renewal);
    for (const [index, ticket] of ['first', 'second'].entries()) {
        expect(new Headers(fetch.mock.calls[index * 2][1]?.headers).get('X-LongLink-Account')).toBe('alice');
        expect(fetch.mock.calls[index * 2]).toEqual([
            '/api/v1/workstations/desktop/access',
            expect.objectContaining({ method: 'POST', body: JSON.stringify(project) })
        ]);
        expect(fetch.mock.calls[index * 2 + 1]).toEqual([
            'https://workspace.example/v1/session',
            expect.objectContaining({
                method: 'POST',
                credentials: 'omit',
                redirect: 'error',
                headers: { Authorization: `Bearer ${ticket}` }
            })
        ]);
    }
});

test('a non-listing handshake rejects readiness and the waiting operation', async () => {
    const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch(req, server) {
            if (server.upgrade(req)) return;
            return new Response(null, { status: 400 });
        },
        websocket: { message(ws) { ws.send('{"ok":true}'); } }
    });
    const socket = new Connection(server.url.origin, credentials, () => {});
    try {
        const listing = socket.send({ op: 'list', path: '' });

        await expect(socket.initial).rejects.toThrow('Invalid workspace response.');
        await expect(listing).rejects.toThrow('Invalid workspace response.');
    } finally {
        socket.close();
        await server.stop(true);
    }
});

test('concurrent operations wait for their own reply and ignore interleaved changes', async () => {
    const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch(req, server) {
            if (server.upgrade(req)) {
                return;
            }
            return new Response(null, { status: 400 });
        },
        websocket: {
            message(ws, raw) {
                if (raw.toString().includes('token')) {
                    ws.send('{"entries":[]}');
                } else if (raw.toString().includes('stat')) {
                    ws.send('{"changed":"new.txt","kind":"added"}');
                    ws.send('{"directory":false,"ctime":12,"mtime":13,"size":8}');
                } else {
                    ws.send('{"entries":[{"name":"note","directory":false}]}');
                }
            }
        }
    });
    const socket = new Connection(server.url.origin, credentials, () => {});
    const changes: string[] = [];
    socket.onChange = (path) => changes.push(path);
    try {
        const [ready, stat, listing] = await Promise.all([
            socket.initial,
            socket.send({ op: 'stat', path: 'note' }),
            socket.send({ op: 'list', path: '' })
        ]);
        expect(ready).toBeUndefined();
        expect(stat).toMatchObject({ size: 8 });
        expect(listing).toMatchObject({ entries: [{ name: 'note' }] });
        expect(changes).toEqual(['new.txt']);
    } finally {
        socket.close();
        await server.stop(true);
    }
});

test('rejects malformed discovery and file replies, then recovers on the same connection', async () => {
    const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        async fetch(req, server) {
            if (server.upgrade(req)) {
                return;
            }
            if (req.method === 'POST') {
                if ((await req.text()).includes('symbols')) return Response.json({ entries: [] });
                return Response.json({ hits: [{ path: 'a', text: 'x' }], limited: false });
            }
            return Response.json([{ name: 9, status: 'idle' }]);
        },
        websocket: {
            message(ws, raw) {
                if (raw.toString().includes('"stat"')) ws.send('{"directory":"false"}');
                else if (raw.toString().includes('status')) ws.send('{"branch":"main","count":1,"files":[{"path":"a/../b","staged":true,"state":"M","original":"head","modified":"index"}]}');
                else ws.send('{"entries":[]}');
            }
        }
    });
    const url = server.url.origin;
    const socket = new Connection(url, credentials, () => {});
    try {
        await expect(discover(url, 'test', new AbortController().signal)).rejects.toThrow('Invalid workspace response');
        await expect(socket.send({ op: 'stat', path: 'test' })).rejects.toThrow('Unexpected server response');
        await expect(socket.send({ op: 'git', action: 'status', path: '' })).rejects.toThrow('Unexpected server response');
        await expect(socket.search({ op: 'search', path: '' })).rejects.toThrow('Unexpected server response');
        await expect(socket.search({ op: 'search', path: '', symbols: 'x' })).rejects.toThrow('Unexpected server response');
        expect(await socket.send({ op: 'list', path: '' })).toEqual({ entries: [] });
    } finally {
        socket.close();
        await server.stop(true);
    }
});

test('an unfinished search leaves the workspace available and can be cancelled independently', async () => {
    const started = Promise.withResolvers<void>();
    const stopped = Promise.withResolvers<void>();
    const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        async fetch(req, server) {
            if (server.upgrade(req)) return;
            req.signal.addEventListener('abort', () => stopped.resolve(), { once: true });
            started.resolve();
            await stopped.promise;
            return new Response(null);
        },
        websocket: { message(ws) { ws.send('{"entries":[]}'); } }
    });
    const socket = new Connection(server.url.origin, credentials, () => {});
    const controller = new AbortController();
    try {
        const search = socket.search({ op: 'search', path: '' }, controller.signal);
        await started.promise;
        expect(await socket.send({ op: 'list', path: '' })).toEqual({ entries: [] });
        controller.abort();
        await expect(search).rejects.toMatchObject({ name: 'AbortError' });
        await stopped.promise;
    } finally {
        stopped.resolve();
        socket.close();
        await server.stop(true);
    }
});

test('discovery stops when the caller cancels the connection', async () => {
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const server = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        async fetch() {
            started.resolve();
            await release.promise;
            return new Response(null);
        }
    });
    const controller = new AbortController();
    try {
        const pending = discover(server.url.origin, 'test', controller.signal);
        await started.promise;
        controller.abort();
        await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    } finally {
        release.resolve();
        await server.stop(true);
    }
});

test('discovery rejects older servers before workspace edits can begin', async () => {
    const server = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        fetch: () => Response.json({ name: 'project', status: 'idle' })
    });
    try {
        await expect(discover(server.url.origin, 'test', new AbortController().signal)).rejects.toThrow('Update longlink');
    } finally {
        await server.stop(true);
    }
});
