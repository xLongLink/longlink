import type { CancellationToken } from '@/base/common/cancellation.js';
import { Emitter, Event } from '@/base/common/event.js';
import type { URI } from '@/base/common/uri.js';
import {
    createFileSystemProviderError, FileChangeType, FileSystemProviderCapabilities, FileSystemProviderErrorCode,
    FileType, type IFileChange
} from '@/platform/files/common/files.js';
import type { FileChange, Operation } from '@/protocol.js';
import { type Connection, type FileRequest, WorkspaceError } from '@/workbench/services/remote/browser/connection.js';

type Transport = Pick<Connection, 'send'>;

export function workspaceFiles(
    root: URI,
    session: () => Pick<Connection, 'send' | 'file'>
) {
    const changeTypes = { added: FileChangeType.ADDED, updated: FileChangeType.UPDATED, deleted: FileChangeType.DELETED };
    const changes = new Emitter<IFileChange[]>();
    const revisions = new Map<string, string>();
    const known = new Map<string, 'listed' | 'seen'>();
    function seen(path: string) {
        if (!known.has(path)) known.set(path, 'seen');
    }
    const prefix = root.path + '/';
    const under = (path: string, parent: string) => path === parent || path.startsWith(parent + '/');
    const errors: Record<string, FileSystemProviderErrorCode> = {
        ENOENT: FileSystemProviderErrorCode.FileNotFound,
        EEXIST: FileSystemProviderErrorCode.FileExists,
        ENOTDIR: FileSystemProviderErrorCode.FileNotADirectory,
        EACCES: FileSystemProviderErrorCode.NoPermissions,
        EPERM: FileSystemProviderErrorCode.NoPermissions,
        EFBIG: FileSystemProviderErrorCode.FileTooLarge
    };

    function relative(uri: URI) {
        if (uri.authority === root.authority && uri.path === root.path) return '';
        if (uri.authority === root.authority && uri.path.startsWith(prefix)) return uri.path.slice(prefix.length);
        throw createFileSystemProviderError('Outside this workspace.', FileSystemProviderErrorCode.FileNotFound);
    }

    async function request(message: Operation | FileRequest) {
        try {
            if (message.op === 'bytes' || message.op === 'put') {
                return await session().file(message);
            }
            return await session().send(message);
        } catch (error) {
            if (error instanceof WorkspaceError && error.code && errors[error.code]) {
                throw createFileSystemProviderError(error.message, errors[error.code]);
            }
            throw error;
        }
    }

    async function find(
        uri: URI,
        query: Omit<Extract<Operation, { op: 'search' }>, 'op' | 'path'>,
        token?: CancellationToken
    ) {
        const controller = new AbortController();
        const subscription = token?.onCancellationRequested(() => controller.abort());
        try {
            if (token?.isCancellationRequested) return { hits: [], limited: false };
            const reply = await session().send({ ...query, op: 'search', path: relative(uri) }, controller.signal);
            if (!('hits' in reply)) throw new Error('Missing search results.');
            return reply;
        } catch (error) {
            if (token?.isCancellationRequested) return { hits: [], limited: false };
            throw error;
        } finally {
            subscription?.dispose();
        }
    }

    async function symbols(query: string, token?: CancellationToken) {
        if (query.length > 256) return [];
        const result = await find(root, { symbols: query }, token);
        return result.hits.flatMap(({ path, text, line, start, end }) =>
            text && line !== undefined && start !== undefined && end !== undefined
                ? [{ uri: root.with({ path: prefix + path }), name: text, line, start, end }]
                : []
        );
    }

    async function configuration(folder: URI) {
        const path = relative(folder);
        const reply = await session().send({ op: 'configuration', path });
        if (!('configuration' in reply)) throw new Error('Missing workspace configuration.');
        known.set(path, 'listed');
        const result: Record<string, Record<string, unknown>> = {};
        for (const [key, { revision, values }] of Object.entries(reply.configuration)) {
            const file = `${path}/${key}.json`;
            seen(file);
            if (!revisions.has(file)) revisions.set(file, revision);
            result[key] = values;
        }
        return result;
    }

    async function packages(folder: URI) {
        const reply = await session().send({ op: 'packages', path: relative(folder) });
        if (!('packages' in reply)) throw new Error('Missing package versions.');
        return reply.packages;
    }

    const provider = {
        capabilities: FileSystemProviderCapabilities.FileReadWrite | FileSystemProviderCapabilities.PathCaseSensitive,
        onDidChangeCapabilities: Event.None,
        onDidChangeFile: changes.event,
        watch() {
            return { dispose() {} };
        },
        async stat(uri: URI) {
            const path = relative(uri);
            const reply = await request({ op: 'stat', path });
            if (!('directory' in reply)) {
                throw new Error('Missing file metadata.');
            }
            seen(path);
            return { ...reply, type: reply.directory ? FileType.Directory : FileType.File };
        },
        async readdir(uri: URI): Promise<[string, FileType][]> {
            const path = relative(uri);
            const reply = await request({ op: 'list', path });
            if (!('entries' in reply)) {
                throw new Error('Missing directory entries.');
            }
            known.set(path, 'listed');
            return reply.entries.map((entry) => {
                seen(path ? `${path}/${entry.name}` : entry.name);
                return [entry.name, entry.directory ? FileType.Directory : FileType.File];
            });
        },
        async readFile(uri: URI) {
            const path = relative(uri);
            const reply = await request({ op: 'bytes', path });
            if (!('data' in reply) || reply.data === undefined) {
                throw new Error('Missing file contents.');
            }
            revisions.set(path, reply.revision);
            seen(path);
            return reply.data;
        },
        async writeFile(uri: URI, content: Uint8Array, options: { create: boolean; overwrite: boolean }) {
            const path = relative(uri);
            const reply = await request({
                op: 'put',
                path,
                data: content,
                create: options.create,
                overwrite: options.overwrite,
                revision: options.overwrite ? revisions.get(path) : undefined
            });
            if (!('revision' in reply)) {
                throw new Error('Missing save confirmation.');
            }
            revisions.set(path, reply.revision);
            seen(path);
        },
        async mkdir(uri: URI) {
            await request({ op: 'mkdir', path: relative(uri) });
        },
        async delete(uri: URI) {
            const path = relative(uri);
            await request({ op: 'delete', path });
            clearTree(path);
        },
        async rename(from: URI, to: URI) {
            const path = relative(from);
            const target = relative(to);
            // A watcher can report the old directory deleted before the rename reply arrives.
            const moved = subtree(known, path);
            await request({ op: 'rename', path, to: target });
            // Preserve the revision a dirty editor actually read, even if the file changed on disk.
            const saved = subtree(revisions, path);
            clearTree(target);
            clearTree(path);
            for (const [suffix, state] of moved) known.set(target + suffix, state);
            for (const [suffix, revision] of saved) revisions.set(target + suffix, revision);
        }
    };
    function subtree<T>(cache: Map<string, T>, path: string) {
        const result = new Map<string, T>();
        for (const [key, value] of cache) {
            if (under(key, path)) result.set(key.slice(path.length), value);
        }
        return result;
    }
    function forget(path: string) {
        for (const key of known.keys()) if (under(key, path)) known.delete(key);
    }
    function clearTree(path: string) {
        forget(path);
        for (const key of revisions.keys()) if (under(key, path)) revisions.delete(key);
    }
    function change(path: string, kind: FileChange['kind']): IFileChange {
        if (kind === 'deleted') {
            if (known.get(path) === 'listed') forget(path);
            else known.delete(path);
        } else seen(path);
        return { resource: root.with({ path: prefix + path }), type: changeTypes[kind] };
    }
    function onChange(path: string, kind: FileChange['kind']) {
        changes.fire([change(path, kind)]);
    }
    async function refresh(socket: Transport) {
        const reply = await socket.send({
            op: 'refresh',
            known: [...known.keys()],
            listed: [...known].filter(([, state]) => state === 'listed').map(([path]) => path),
            read: [...revisions.keys()].filter((path) => known.has(path))
        });
        if (!('added' in reply)) throw new Error('Invalid folder refresh.');
        return () => {
            const pending: IFileChange[] = [];
            for (const path of reply.replaced) known.set(path, 'seen');
            for (const kind of ['deleted', 'added', 'updated'] as const) {
                for (const path of reply[kind]) pending.push(change(path, kind));
            }
            if (pending.length) changes.fire(pending);
        };
    }
    return { provider, relative, find, symbols, packages, configuration, onChange, refresh };
}
