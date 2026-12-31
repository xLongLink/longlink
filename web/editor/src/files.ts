import { Connection, type FileRequest, WorkspaceError } from './connection';
import type { Operation, Reply } from './protocol';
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
type Listing = Extract<Reply, { entries: unknown }>;

async function listFolders(socket: Transport, paths: string[]): Promise<(string[] | null)[]> {
    try {
        const reply = await socket.send({ op: 'refresh', paths });
        if (!('listings' in reply) || reply.listings.length !== paths.length) {
            throw new Error('Invalid folder refresh.');
        }
        return reply.listings;
    } catch (error) {
        if (paths.length === 1 || !(error instanceof WorkspaceError && error.code === 'EFBIG')) throw error;
        const middle = Math.floor(paths.length / 2);
        const first = await listFolders(socket, paths.slice(0, middle));
        return first.concat(await listFolders(socket, paths.slice(middle)));
    }
}

export function workspaceFiles(
    engine: Pick<Engine, 'files' | 'Emitter' | 'Event'>,
    root: Resource,
    session: () => Pick<Connection, 'send' | 'file'>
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
            if (message.op === 'bytes' || message.op === 'put' || message.op === 'importSpreadsheet') {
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

    async function find(uri: Resource, query: Omit<Extract<Operation, { op: 'search' }>, 'op' | 'path'>, token?: CancellationToken) {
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

    async function packages(folder: Resource) {
        const reply = await session().send({ op: 'packages', path: relative(folder) });
        if (!('packages' in reply)) throw new Error('Missing package versions.');
        return reply.packages;
    }

    async function filmMedia(uri: Resource, backup?: Uint8Array) {
        const path = relative(uri);
        const reply = await request({
            op: 'filmMedia',
            path,
            backup: backup?.toBase64(),
            revision: revisions.get(path)
        });
        if (!('clips' in reply)) throw new Error('Missing FilmCraft media list.');
        return reply.clips;
    }

    async function importSpreadsheet(uri: Resource) {
        const path = relative(uri);
        const reply = await request({ op: 'importSpreadsheet', path });
        if (!('data' in reply) || !reply.data) {
            throw new Error('Missing converted spreadsheet.');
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
    function change(path: string, deleted: boolean): Change {
        const type = deleted ? files.deleted : known.has(path) ? files.updated : files.added;
        if (deleted) known.delete(path);
        else seen(path);
        return { resource: root.with({ path: prefix + path }), type };
    }
    function onChange(path: string, deleted: boolean) {
        if (deleted && known.get(path) === 'listed') forget(path);
        changes.fire([change(path, deleted)]);
    }
    async function refresh(socket: Transport, { entries, refreshLimit }: Listing) {
        // Listing a directory also restores its server-side watcher.
        const parentOf = (path: string) => path.substring(0, path.lastIndexOf('/'));
        const parents = new Set<string>();
        for (const [path, state] of known) {
            if (state === 'listed') parents.add(path);
            if (revisions.has(path)) parents.add(parentOf(path));
        }
        parents.delete('');
        const folders = [...parents];
        const current = new Set(entries.map((entry) => entry.name));
        const missing = new Set<string>();
        const size = refreshLimit ?? 1;
        for (let i = 0; i < folders.length; i += size) {
            const batch = folders.slice(i, i + size);
            const listings = await listFolders(socket, batch);
            for (const [index, names] of listings.entries()) {
                const parent = batch[index];
                if (!names) missing.add(parent);
                else for (const name of names) current.add(`${parent}/${name}`);
            }
        }
        parents.add('');
        const pending: Change[] = [];
        for (const path of known.keys()) {
            if (missing.has(path) && current.has(path)) known.set(path, 'seen');
            if (path && (parents.has(parentOf(path)) || missing.has(path)) && !current.has(path)) {
                pending.push(change(path, true));
            }
        }
        for (const path of current) {
            if (!known.has(path) || revisions.has(path)) {
                pending.push(change(path, false));
            }
        }
        return () => {
            if (pending.length) changes.fire(pending);
        };
    }
    return { provider, relative, find, symbols, packages, filmMedia, importSpreadsheet, onChange, refresh };
}
