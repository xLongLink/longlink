import { expect, test } from 'bun:test';

import { VSBuffer } from '@/base/common/buffer.js';
import { CancellationTokenSource } from '@/base/common/cancellation.js';
import { DisposableStore } from '@/base/common/lifecycle.js';
import { URI } from '@/base/common/uri.js';
import { FileService } from '@/platform/files/common/fileService.js';
import { ETAG_DISABLED, FileChangeType, FileOperationResult, FileSystemProviderErrorCode } from '@/platform/files/common/files.js';
import { NullLogService } from '@/platform/log/common/log.js';
import type { Operation, Reply } from '@/protocol';
import { workspaceFiles } from '@/workbench/services/files/browser/workspaceFiles.js';
import { type FileRequest, WorkspaceError } from '@/workbench/services/remote/browser/connection.js';
import { fileBackupMeta, restoreFileMetadata, selectResolvedFileStat } from '@/workbench/services/workingCopy/common/workingCopyBackup.js';

function uri(path: string) {
    return URI.from({ scheme: 'vswork', authority: 'server', path });
}

function setup(
    reply: (request: Operation, signal?: AbortSignal) => Reply | Promise<Reply>,
    file: (request: FileRequest) => { revision: string; data: Uint8Array<ArrayBuffer> } = () => { throw new Error('Unexpected file request'); }
) {
    const events: unknown[] = [];
    const socket = {
        send: (request: Operation) => Promise.try(reply, request),
        async search(request: Extract<Operation, { op: 'search' }>, signal?: AbortSignal) {
            const result = await reply(request, signal);
            if (!('hits' in result)) throw new Error('Expected search results');
            return result;
        },
        file: (request: FileRequest) => Promise.try(file, request)
    };
    const files = workspaceFiles(uri('/root'), () => socket);
    files.provider.onDidChangeFile(event => events.push(event));
    return { ...files, events, socket };
}

test('provider maps IDE errors for metadata and binary transfers and preserves save conflicts', async () => {
    const conflict = new WorkspaceError('Conflict', 'ESTALE');
    const { provider } = setup(() => {
        throw new WorkspaceError('Missing', 'ENOENT');
    }, request => {
        if (request.op === 'bytes') throw new WorkspaceError('Denied', 'EACCES');
        throw conflict;
    });
    const path = uri('/root/file');

    await expect(provider.stat(path)).rejects.toMatchObject({ code: FileSystemProviderErrorCode.FileNotFound });
    await expect(provider.readFile(path)).rejects.toMatchObject({ code: FileSystemProviderErrorCode.NoPermissions });
    await expect(provider.writeFile(path, Uint8Array.of(1), { create: false, overwrite: true })).rejects.toMatchObject({
        fileOperationResult: FileOperationResult.FILE_MODIFIED_SINCE
    });
});

test('a recovered draft keeps its own revision across equal-size external edits and incidental reads', async () => {
    const path = uri('/root/file');
    let disk = 'base';
    const connect = () => setup(
        () => ({ directory: false, size: 4, mtime: 1, ctime: 1 }),
        request => {
            if (request.op === 'bytes') return { data: new TextEncoder().encode(disk), revision: disk };
            if (request.revision !== undefined && request.revision !== disk) throw new WorkspaceError('Conflict', 'ESTALE');
            disk = new TextDecoder().decode(request.data);
            return { data: new Uint8Array(), revision: disk };
        }
    ).provider;
    using lifetime = new DisposableStore();
    const files = lifetime.add(new FileService(new NullLogService()));
    const initial = files.registerProvider(path.scheme, connect());
    const backup = fileBackupMeta(await files.readFile(path), false);
    if (!backup) throw new Error('Missing file metadata');
    initial.dispose();
    disk = 'edit';
    lifetime.add(files.registerProvider(path.scheme, connect()));
    const newer = await files.readFile(path, { etag: backup.etag });
    expect(newer.value.toString()).toBe('edit');
    expect(newer.revision).toBe('edit');

    const draft = VSBuffer.fromString('mine');
    const conflict = { fileOperationResult: FileOperationResult.FILE_MODIFIED_SINCE };
    await expect(files.writeFile(path, draft, restoreFileMetadata(backup))).rejects.toMatchObject(conflict);
    const legacy = restoreFileMetadata({ ...backup, revision: undefined });
    await expect(files.writeFile(path, draft, legacy)).rejects.toMatchObject(conflict);
    expect(disk).toBe('edit');

    disk = 'base';
    const firstSave = await files.writeFile(path, draft, restoreFileMetadata(backup));
    expect(disk).toBe('mine');
    disk = 'edit';
    await expect(files.writeFile(path, draft, firstSave)).rejects.toMatchObject(conflict);

    const saved = await files.writeFile(path, draft, { revision: ETAG_DISABLED });
    expect(disk).toBe('mine');
    await expect(files.writeFile(path, VSBuffer.fromString('late'), newer)).rejects.toMatchObject(conflict);
    await files.writeFile(path, VSBuffer.fromString('next'), saved);
    expect(disk).toBe('next');
});

test('a save advances its revision across clock rollback unless a resolve replaced its baseline', async () => {
    const path = uri('/root/file');
    let mtime = 10;
    let disk = 'base';
    const { provider } = setup(
        () => ({ directory: false, size: 4, mtime, ctime: 1 }),
        request => {
            if (request.op === 'bytes') return { data: new TextEncoder().encode(disk), revision: disk };
            if (request.revision !== disk) throw new WorkspaceError('Conflict', 'ESTALE');
            disk = new TextDecoder().decode(request.data);
            return { data: new Uint8Array(), revision: disk };
        }
    );
    using lifetime = new DisposableStore();
    const files = lifetime.add(new FileService(new NullLogService()));
    lifetime.add(files.registerProvider(path.scheme, provider));
    const base = { ...(await files.readFile(path)), isFile: true, isDirectory: false, isSymbolicLink: false, children: undefined };

    mtime = 5;
    const saved = await files.writeFile(path, VSBuffer.fromString('mine'), base);
    const current = selectResolvedFileStat(base, saved, base);
    const next = await files.writeFile(path, VSBuffer.fromString('next'), current);
    expect(disk).toBe('next');

    disk = 'edit';
    const resolved = { ...current, ...(await files.readFile(path, { etag: current.etag })) };
    const afterLateSave = selectResolvedFileStat(resolved, next, current);
    await files.writeFile(path, VSBuffer.fromString('last'), afterLateSave);
    expect(disk).toBe('last');
});

test('cancelling a search aborts the request and skips further searches with the same token', async () => {
    const source = new CancellationTokenSource();
    const signals: AbortSignal[] = [];
    const { symbols } = setup(async (_, signal) => {
        if (!signal) throw new Error('Missing cancellation signal');
        signals.push(signal);
        await Promise.resolve();
        signal.throwIfAborted();
        return { hits: [], limited: false };
    });

    const pending = symbols('start', source.token);
    source.cancel();

    expect(await pending).toEqual([]);
    expect(await symbols('next', source.token)).toEqual([]);
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(true);
    source.dispose();
});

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
        { resource: { path: '/root/src/old' }, type: FileChangeType.DELETED },
        { resource: { path: '/root/lib' }, type: FileChangeType.DELETED },
        { resource: { path: '/root/lib/old' }, type: FileChangeType.DELETED },
        { resource: { path: '/root/src/new' }, type: FileChangeType.ADDED }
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
