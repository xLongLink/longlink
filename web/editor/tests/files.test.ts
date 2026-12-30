import { expect, test } from 'bun:test';

import { WorkspaceError } from '../src/connection';
import { type Resource, workspaceFiles } from '../src/files';
import type { Operation, Reply } from '../src/protocol';

function uri(path: string): Resource {
    return { authority: 'server', path, with: (change) => uri(change.path) };
}

function setup(send: (request: Operation) => Promise<Reply>, compactReads = false, searchFilters = false) {
    const events: unknown[] = [];
    const socket = { send };
    const engine = {
        Event: { None: undefined },
        Emitter: class<T> {
            event = undefined;
            fire(value: T) { events.push(value); }
        },
        files: {
            capabilities: 0, file: 1, directory: 2, added: 1, updated: 2, deleted: 3,
            errors: {}, createError: (message: string) => new Error(message)
        }
    };
    return { ...workspaceFiles(engine, uri('/root'), () => socket, compactReads, searchFilters), events, socket };
}

test('search pushes simple extension sets to capable servers and preserves mixed glob searches', async () => {
    const filters: (string[] | undefined)[] = [];
    async function search(request: Operation) {
        if (request.op !== 'search') throw new Error('Expected search');
        filters.push(request.extensions);
        return { hits: [], limited: false };
    }
    const current = setup(search, true, true);
    const legacy = setup(search);
    const includes = ['**/*.js', '**/*.ts'];
    await current.find(uri('/root'), undefined, true, undefined, includes);
    await current.find(uri('/root'), undefined, true, undefined, [...includes, 'src/**']);
    await legacy.find(uri('/root'), undefined, true, undefined, includes);
    expect(filters).toEqual([['js', 'ts'], undefined, undefined]);
});

test('reconnect batches listings, reports missed changes and falls back for older servers', async () => {
    const requests: Operation[] = [];
    const { provider, refresh, socket, events } = setup(async (request) => {
        requests.push(request);
        if (request.op === 'list') return { entries: [{ name: 'old', directory: false }] };
        if (request.op === 'refresh') return { listings: [['new'], null] };
        throw new Error('Unexpected request');
    });
    for (const path of ['src', 'lib']) await provider.readdir(uri('/root/' + path));
    requests.length = 0;
    const entries = [{ name: 'src', directory: true }];
    const publish = await refresh(socket, { entries, refreshLimit: 32 });
    expect(requests).toEqual([{ op: 'refresh', paths: ['src', 'lib'] }]);
    expect(events).toHaveLength(0);
    publish();
    expect(events[0]).toMatchObject([
        { resource: { path: '/root/src/old' }, type: 3 },
        { resource: { path: '/root/lib' }, type: 3 },
        { resource: { path: '/root/lib/old' }, type: 3 },
        { resource: { path: '/root/src/new' }, type: 1 }
    ]);
    requests.length = 0;
    await refresh(socket, { entries });
    expect(requests).toEqual([{ op: 'list', path: 'src' }]);
});

test('a directory move preserves save conflicts and frees the old path without touching siblings', async () => {
    const disk = new Map([['src/sub/file', 'original'], ['src-other/file', 'sibling']]);
    const { provider } = setup(async (request) => {
        if (request.op === 'bytes') return { revision: disk.get(request.path)!, data: 'YQ==' };
        if (request.op === 'rename') {
            disk.delete('src/sub/file');
            disk.set('moved/sub/file', 'external change');
            disk.set('src/sub/file', 'new file');
            disk.set('src-other/file', 'another change');
            return { ok: true };
        }
        if (request.op === 'write') {
            if (request.revision !== disk.get(request.path)) throw new WorkspaceError('Conflict', 'ESTALE');
            return { revision: 'saved' };
        }
        throw new Error('Unexpected request');
    });
    await provider.readFile(uri('/root/src/sub/file'));
    await provider.readFile(uri('/root/src-other/file'));
    await provider.rename(uri('/root/src'), uri('/root/moved'));
    const save = (path: string) => provider.writeFile(uri('/root/' + path), new Uint8Array(), { create: false, overwrite: true });
    await expect(save('moved/sub/file')).rejects.toThrow('Conflict');
    await expect(save('src-other/file')).rejects.toThrow('Conflict');
    await save('src/sub/file');
});

test('a watcher deletion before the rename reply still restores watches at the new path', async () => {
    const listed: string[] = [];
    const { provider, socket, onChange, refresh } = setup(async (request) => {
        if (request.op === 'list') {
            listed.push(request.path);
            return { entries: [] };
        }
        if (request.op === 'rename') {
            onChange('before', true);
            return { ok: true };
        }
        throw new Error('Unexpected request');
    });
    await provider.readdir(uri('/root/before'));
    await provider.readdir(uri('/root/before/sub'));
    await provider.rename(uri('/root/before'), uri('/root/after'));
    listed.length = 0;
    await refresh(socket, { entries: [{ name: 'after', directory: true }] });
    expect(listed).toEqual(['after', 'after/sub']);
});

test('overwriting an unopened file gets only its revision when supported', async () => {
    for (const compact of [false, true]) {
        const requests: Operation[] = [];
        const { provider } = setup(async (request) => {
            requests.push(request);
            return request.op === 'write' ? { revision: 'saved' } : { revision: 'current' };
        }, compact);
        await provider.writeFile(uri('/root/report'), Uint8Array.of(65), { create: true, overwrite: true });
        expect(requests).toEqual([
            { op: compact ? 'revision' : 'bytes', path: 'report' },
            { op: 'write', path: 'report', data: 'QQ==', revision: 'current' }
        ]);
    }
});
