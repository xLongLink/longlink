import { expect, test } from 'bun:test';

import { type FileRequest, WorkspaceError } from '../../src/connection';
import { type Resource, workspaceFiles } from '../../src/files';
import type { Operation, Reply } from '../../src/protocol';

function uri(path: string): Resource {
    return { authority: 'server', path, with: (change) => uri(change.path) };
}

function setup(reply: (request: Operation) => Reply, file: (request: FileRequest) => { revision: string; data: Uint8Array<ArrayBuffer> } = () => { throw new Error('Unexpected file request'); }) {
    const events: unknown[] = [];
    const socket = {
        send: (request: Operation) => Promise.try(reply, request),
        file: (request: FileRequest) => Promise.try(file, request),
        async filmMedia(): Promise<never> { throw new Error('Unexpected film project'); }
    };
    const engine = {
        Event: { None: undefined },
        Emitter: class<T> {
            event = undefined;
            fire(value: T) {
                events.push(value);
            }
        },
        files: {
            capabilities: 0,
            file: 1,
            directory: 2,
            added: 1,
            updated: 2,
            deleted: 3,
            errors: {},
            createError: (message: string) => new Error(message)
        }
    };
    return { ...workspaceFiles(engine, uri('/root'), () => socket), events, socket };
}

test('symbol search resolves complete hits inside the workspace and skips oversized queries', async () => {
    const queries: string[] = [];
    const { symbols } = setup((request) => {
        if (request.op !== 'search' || !request.symbols) throw new Error('Expected a symbol search');
        queries.push(request.symbols);
        return {
            hits: [
                { path: 'src/app.ts', text: 'start', line: 0, start: 0, end: 5 },
                { path: 'src/other.ts', text: 'start' }
            ],
            limited: false
        };
    });

    const matches = await symbols('start');
    const oversized = await symbols('x'.repeat(257));

    expect(matches).toMatchObject([
        { uri: { authority: 'server', path: '/root/src/app.ts' }, name: 'start', line: 0, start: 0, end: 5 }
    ]);
    expect(oversized).toEqual([]);
    expect(queries).toEqual(['start']);
});

test('reconnect publishes the server delta only once the connection is active', async () => {
    const requests: Operation[] = [];
    const { provider, refresh, socket, events } = setup((request) => {
        requests.push(request);
        if (request.op === 'list') return { entries: [{ name: 'old', directory: false }] };
        if (request.op === 'refresh') return { added: ['src/new'], deleted: ['src/old', 'lib', 'lib/old'], updated: [], replaced: [] };
        throw new Error('Unexpected request');
    });
    for (const path of ['src', 'lib']) await provider.readdir(uri('/root/' + path));
    requests.length = 0;
    const publish = await refresh(socket);
    expect(requests).toMatchObject([{ op: 'refresh', listed: ['src', 'lib'] }]);
    expect(events).toHaveLength(0);
    publish();
    expect(events[0]).toMatchObject([
        { resource: { path: '/root/src/old' }, type: 3 },
        { resource: { path: '/root/lib' }, type: 3 },
        { resource: { path: '/root/lib/old' }, type: 3 },
        { resource: { path: '/root/src/new' }, type: 1 }
    ]);
});

test('a directory move preserves save conflicts and frees the old path without touching siblings', async () => {
    const disk = new Map([
        ['src/sub/file', 'original'],
        ['src-other/file', 'sibling']
    ]);
    const { provider } = setup((request) => {
        if (request.op === 'rename') {
            disk.delete('src/sub/file');
            disk.set('moved/sub/file', 'external change');
            disk.set('src/sub/file', 'new file');
            disk.set('src-other/file', 'another change');
            return { ok: true };
        }
        throw new Error('Unexpected request');
    }, (request) => {
        if (request.op === 'bytes') return { revision: disk.get(request.path)!, data: Uint8Array.of(65) };
        if (request.op === 'put') {
            if (request.revision !== undefined && request.revision !== disk.get(request.path))
                throw new WorkspaceError('Conflict', 'ESTALE');
            return { revision: 'saved', data: new Uint8Array() };
        }
        throw new Error('Unexpected request');
    });
    await provider.readFile(uri('/root/src/sub/file'));
    await provider.readFile(uri('/root/src-other/file'));
    await provider.rename(uri('/root/src'), uri('/root/moved'));
    const save = (path: string) =>
        provider.writeFile(uri('/root/' + path), new Uint8Array(), { create: false, overwrite: true });
    await expect(save('moved/sub/file')).rejects.toThrow('Conflict');
    await expect(save('src-other/file')).rejects.toThrow('Conflict');
    await save('src/sub/file');
});

test('a watcher deletion before the rename reply still restores watches at the new path', async () => {
    const listed: string[] = [];
    const { provider, socket, onChange, refresh } = setup((request) => {
        if (request.op === 'list') {
            return { entries: [] };
        }
        if (request.op === 'refresh') {
            listed.push(...request.listed);
            return { added: [], deleted: [], updated: [], replaced: [] };
        }
        if (request.op === 'rename') {
            onChange('before', 'deleted');
            return { ok: true };
        }
        throw new Error('Unexpected request');
    });
    await provider.readdir(uri('/root/before'));
    await provider.readdir(uri('/root/before/sub'));
    await provider.rename(uri('/root/before'), uri('/root/after'));
    listed.length = 0;
    await refresh(socket);
    expect(listed).toEqual(['after', 'after/sub']);
});

test('save as skips the preflight read and protects the next save with the returned revision', async () => {
    const revisions: (string | undefined)[] = [];
    const { provider } = setup(() => { throw new Error('Unexpected socket request'); }, (request) => {
        if (request.op !== 'put') throw new Error('Unexpected preflight');
        revisions.push(request.revision);
        return { revision: 'saved', data: new Uint8Array() };
    });
    const options = { create: true, overwrite: true };

    await provider.writeFile(uri('/root/report'), Uint8Array.of(65), options);
    await provider.writeFile(uri('/root/report'), Uint8Array.of(66), options);

    expect(revisions).toEqual([undefined, 'saved']);
});
