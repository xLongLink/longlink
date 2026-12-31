import { expect, test } from 'bun:test';

import { Connection, discover, endpoint, openSocket } from '../src/connection';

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
                    ws.send('{"changed":"new.txt","deleted":false}');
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
        const [stat, listing] = await Promise.all([
            socket.send({ op: 'stat', path: 'note' }),
            socket.send({ op: 'list', path: '' })
        ]);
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
        fetch(req, server) {
            if (server.upgrade(req)) {
                return;
            }
            return Response.json([{ name: 9, status: 'idle' }]);
        },
        websocket: {
            message(ws, raw) {
                if (raw.toString().includes('"stat"')) ws.send('{"directory":"false"}');
                else if (raw.toString().includes('status')) ws.send('{"branch":"main","count":1,"files":[{"path":"a/../b","staged":true,"state":"M","original":"head","modified":"index"}]}');
                else if (raw.toString().includes('search')) ws.send('{"hits":[{"path":"a","text":"x"}],"limited":false}');
                else ws.send('{"entries":[]}');
            }
        }
    });
    const url = server.url.origin;
    const socket = new Connection(url, credentials, () => {});
    try {
        await expect(discover(url, 'test')).rejects.toThrow('Invalid workspace response');
        await expect(socket.send({ op: 'stat', path: 'test' })).rejects.toThrow('Unexpected server response');
        await expect(socket.send({ op: 'git', action: 'status', path: '' })).rejects.toThrow('Unexpected server response');
        await expect(socket.send({ op: 'search', path: '' })).rejects.toThrow('Unexpected server response');
        expect(await socket.send({ op: 'list', path: '' })).toEqual({ entries: [] });
    } finally {
        socket.close();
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
        await expect(discover(server.url.origin, 'test')).rejects.toThrow('Update longlink-ide');
    } finally {
        await server.stop(true);
    }
});
