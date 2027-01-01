import { Connection, type FileRequest, WorkspaceError } from './connection';
import type { FileChange, Operation } from './protocol';
import type { CancellationToken } from './vs/base/common/cancellation';

export interface Resource {
    authority: string;
    path: string;
    with(change: { path: string }): Resource;
}

interface Change {
    resource: Resource;
    type: number;
}
export interface Engine {
    URI: { from(parts: { scheme: string; authority: string; path: string }): Resource };
    Emitter: new <T>() => { event: unknown; fire(value: T): void };
    Event: { None: unknown };
    files: {
        capabilities: number;
        file: number;
        directory: number;
        added: number;
        updated: number;
        deleted: number;
        errors: Record<string, string>;
        createError(message: string, code: string): Error;
    };
    create(container: HTMLElement, options: object): void;
    window: {
        createTerminal(options: { name: string; pty: object }): Promise<void>;
        showInformationMessage(text: string, ...choices: string[]): Promise<string | undefined>;
    };
}

type Transport = Pick<Connection, 'send'>;

export function workspaceFiles(
    engine: Pick<Engine, 'files' | 'Emitter' | 'Event'>,
    root: Resource,
    session: () => Pick<Connection, 'send' | 'file'> & Partial<Pick<Connection, 'filmMedia'>>
) {
    const { files } = engine;
    const changes = new engine.Emitter<Change[]>();
    const revisions = new Map<string, string>();
    const known = new Map<string, 'listed' | 'seen'>();
    function seen(path: string) {
        if (!known.has(path)) known.set(path, 'seen');
    }
    const prefix = root.path + '/';
    const under = (path: string, parent: string) => path === parent || path.startsWith(parent + '/');
    const errors: Record<string, string> = {
        ENOENT: 'FileNotFound',
        EEXIST: 'FileExists',
        ENOTDIR: 'FileNotADirectory',
        EACCES: 'NoPermissions',
        EPERM: 'NoPermissions',
        EFBIG: 'FileTooLarge'
    };

    function relative(uri: Resource) {
        if (uri.authority === root.authority && uri.path === root.path) return '';
        if (uri.authority === root.authority && uri.path.startsWith(prefix)) return uri.path.slice(prefix.length);
        throw files.createError('Outside this workspace.', files.errors.FileNotFound);
    }

    async function request(message: Operation | FileRequest) {
        try {
            if (message.op === 'bytes' || message.op === 'put' || message.op === 'importDocument') {
                return await session().file(message);
            }
            return await session().send(message);
        } catch (error) {
            if (error instanceof WorkspaceError && error.code && errors[error.code]) {
                throw files.createError(error.message, files.errors[errors[error.code]]);
            }
            throw error;
        }
    }

    async function find(
        uri: Resource,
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

    async function configuration(folder: Resource) {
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

    async function packages(folder: Resource) {
        const reply = await session().send({ op: 'packages', path: relative(folder) });
        if (!('packages' in reply)) throw new Error('Missing package versions.');
        return reply.packages;
    }

    async function filmMedia(uri: Resource, backup?: Uint8Array) {
        const path = relative(uri);
        const connection = session();
        if (!connection.filmMedia) throw new Error('Media unavailable.');
        return connection.filmMedia(path, revisions.get(path), backup);
    }

    async function importDocument(uri: Resource) {
        const path = relative(uri);
        const reply = await request({ op: 'importDocument', path });
        if (!('data' in reply) || !reply.data) {
            throw new Error('Missing converted document.');
        }
        return reply.data;
    }

    const provider = {
        capabilities: files.capabilities,
        onDidChangeCapabilities: engine.Event.None,
        onDidChangeFile: changes.event,
        watch() {
            return { dispose() {} };
        },
        async stat(uri: Resource) {
            const path = relative(uri);
            const reply = await request({ op: 'stat', path });
            if (!('directory' in reply)) {
                throw new Error('Missing file metadata.');
            }
            seen(path);
            return { ...reply, type: reply.directory ? files.directory : files.file };
        },
        async readdir(uri: Resource) {
            const path = relative(uri);
            const reply = await request({ op: 'list', path });
            if (!('entries' in reply)) {
                throw new Error('Missing directory entries.');
            }
            known.set(path, 'listed');
            return reply.entries.map((entry) => {
                seen(path ? `${path}/${entry.name}` : entry.name);
                return [entry.name, entry.directory ? files.directory : files.file];
            });
        },
        async readFile(uri: Resource) {
            const path = relative(uri);
            const reply = await request({ op: 'bytes', path });
            if (!('data' in reply) || reply.data === undefined) {
                throw new Error('Missing file contents.');
            }
            revisions.set(path, reply.revision);
            seen(path);
            return reply.data;
        },
        async writeFile(uri: Resource, content: Uint8Array, options: { create: boolean; overwrite: boolean }) {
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
        async mkdir(uri: Resource) {
            await request({ op: 'mkdir', path: relative(uri) });
        },
        async delete(uri: Resource) {
            const path = relative(uri);
            await request({ op: 'delete', path });
            clearTree(path);
        },
        async rename(from: Resource, to: Resource) {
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
    function change(path: string, kind: FileChange['kind']): Change {
        if (kind === 'deleted') {
            if (known.get(path) === 'listed') forget(path);
            else known.delete(path);
        } else seen(path);
        return { resource: root.with({ path: prefix + path }), type: files[kind] };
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
            const pending: Change[] = [];
            for (const path of reply.replaced) known.set(path, 'seen');
            for (const kind of ['deleted', 'added', 'updated'] as const) {
                for (const path of reply[kind]) pending.push(change(path, kind));
            }
            if (pending.length) changes.fire(pending);
        };
    }
    return { provider, relative, find, symbols, packages, configuration, filmMedia, importDocument, onChange, refresh };
}
