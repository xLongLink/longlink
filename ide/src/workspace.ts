import {
    accessSync,
    chmodSync,
    constants,
    type FSWatcher,
    lstatSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    renameSync,
    rmdirSync,
    rmSync,
    unlinkSync,
    watch,
    writeFileSync
} from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';

import { filmMedia, importSpreadsheet } from './artcraft';
import { git } from './git';
import type { FileChange, Operation, Reply } from './protocol';
import { search } from './search';

export const binaryLimit = 16 * 1024 * 1024;
const refreshLimit = 32;

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

function lockedPackages(target: string) {
    const stat = lstatSync(target, { throwIfNoEntry: false });
    if (!stat?.isFile() || stat.size > 5 * 1024 * 1024) return {};
    const lock: unknown = JSON.parse(readFileSync(target, 'utf8'));
    if (!isRecord(lock)) return {};
    const modern = isRecord(lock.packages);
    const entries = modern ? lock.packages : lock.dependencies;
    if (!isRecord(entries)) return {};
    const packages: Record<string, string> = Object.create(null);
    for (const [path, entry] of Object.entries(entries)) {
        if (modern && !path.startsWith('node_modules/')) continue;
        const name = modern ? path.slice('node_modules/'.length) : path;
        if (!/^(?:@[^/]+\/)?[^/]+$/.test(name)) continue;
        if (isRecord(entry) && typeof entry.version === 'string' && entry.version) {
            packages[name] = entry.version;
        }
    }
    return packages;
}

export function createWorkspace(root: string, notify: (change: FileChange) => void) {
    const watchers = new Map<string, FSWatcher>();

    function observe(folder: string, path: string) {
        if (watchers.has(folder) || watchers.size >= 512) {
            return;
        }
        try {
            const watcher = watch(folder, (_, name) => {
                if (watchers.get(folder) !== watcher || !name || name.startsWith('.vswork-')) {
                    return;
                }
                const changed = path ? `${path}/${name}` : name;
                try {
                    const info = lstatSync(join(folder, name), { throwIfNoEntry: false });
                    notify({ changed, deleted: !info });
                } catch {
                    // A watched directory may have been moved or unmounted.
                    remove();
                }
            });
            const remove = () => {
                watcher.close();
                if (watchers.get(folder) === watcher) watchers.delete(folder);
            };
            watcher.on('error', remove);
            watchers.set(folder, watcher);
        } catch {
            // Some network filesystems do not support watching.
        }
    }

    function resolvePath(path: string) {
        let target = root;
        for (const segment of path ? path.split('/') : []) {
            if (!segment || segment === '.' || segment === '..' || /[\\:\0]/.test(segment)) {
                throw new Error('Invalid path');
            }
            target = join(target, segment);
            if (lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink()) {
                throw new Error('Symbolic link');
            }
        }
        return target;
    }

    function write(target: string, bytes: Uint8Array, mode: number | undefined) {
        if (mode === undefined) {
            writeFileSync(target, bytes, { flag: 'wx' });
        } else {
            accessSync(target, constants.W_OK);
            const temp = join(dirname(target), `.vswork-${crypto.randomUUID()}`);
            try {
                writeFileSync(temp, bytes, { flag: 'wx', mode: 0o600 });
                chmodSync(temp, mode & 0o777);
                renameSync(temp, target);
            } finally {
                rmSync(temp, { force: true });
            }
        }
    }

    async function file(req: Request, params: URLSearchParams, headers: Record<string, string>) {
        const fail = (status: number, error: string, code?: string) => Response.json({ error, code }, { status, headers });
        const path = params.get('path');
        if (!path) return fail(400, 'Missing file path.');
        if (req.method !== 'GET' && req.method !== 'PUT') return fail(405, 'Unsupported file operation.');
        try {
            const data = req.method === 'PUT' ? await req.bytes() : undefined;
            const target = resolvePath(path);
            const stat = lstatSync(target, { throwIfNoEntry: false });
            if (stat && (!stat.isFile() || stat.size > binaryLimit)) return fail(413, 'Invalid or oversized file.', 'EFBIG');
            if (data) {
                const create = params.get('create');
                const overwrite = params.get('overwrite');
                const revision = req.headers.get('If-Match');
                if ((create !== 'true' && create !== 'false') || (overwrite !== 'true' && overwrite !== 'false')) {
                    return fail(400, 'Missing create or overwrite policy.');
                }
                if (!stat && (create === 'false' || revision !== null)) return fail(404, 'File missing.', 'ENOENT');
                if (stat && overwrite === 'false') return fail(409, 'File already exists.', 'EEXIST');
                if (revision !== null && revision !== `"${Bun.SHA256.hash(readFileSync(target), 'hex')}"`) {
                    return fail(412, 'File changed on disk. Compare your edits before saving.', 'ESTALE');
                }
                write(target, data, stat?.mode);
                return new Response(null, { status: 204, headers: { ...headers, ETag: `"${Bun.SHA256.hash(data, 'hex')}"` } });
            }
            if (!stat) return fail(404, 'File missing.', 'ENOENT');
            const source = readFileSync(target);
            const result = params.has('xlsx') ? await importSpreadsheet(path, source, binaryLimit) : { data: source };
            if (result.data === undefined) return fail(422, result.error);
            return new Response(result.data, {
                headers: { ...headers, 'Content-Type': 'application/octet-stream', ETag: `"${Bun.SHA256.hash(result.data, 'hex')}"` }
            });
        } catch (error) {
            const code = error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
            return fail(400, 'Cannot access this file. Check its location and permissions.', code);
        }
    }

    function list(path: string, target: string) {
        const entries = readdirSync(target, { withFileTypes: true })
            .filter((item) => item.isFile() || item.isDirectory());
        observe(target, path);
        return entries;
    }

    function execute(request: Exclude<Operation, { op: 'language' }>, signal?: AbortSignal): Reply | Promise<Reply> {
        if (request.op === 'refresh') {
            if (!request.paths.length || request.paths.length > refreshLimit) return { error: 'Invalid refresh size.' };
            const listings: (string[] | null)[] = [];
            let size = 0;
            for (const path of request.paths) {
                try {
                    const names = list(path, resolvePath(path)).map((item) => item.name);
                    size += Buffer.byteLength(JSON.stringify(names));
                    if (size > binaryLimit) return { error: 'Directory listings too large.', code: 'EFBIG' };
                    listings.push(names);
                } catch (error) {
                    if (!(error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR'))) {
                        throw error;
                    }
                    listings.push(null);
                }
            }
            return { listings };
        }
        const { path, op } = request;
        if (op === 'packages') {
            const lock = resolvePath(path ? `${path}/package-lock.json` : 'package-lock.json');
            return { packages: lockedPackages(lock) };
        }
        const target = resolvePath(path);
        if (op === 'git') {
            return git(root, request);
        }
        if (op === 'search') {
            return search(target, request, signal);
        }
        if (!path && op !== 'list' && op !== 'stat') {
            return { error: 'Cannot modify the workspace root.' };
        }
        if (op === 'list') {
            const entries = list(path, target)
                .map((item) => ({ name: item.name, directory: item.isDirectory() }))
                .sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name));
            return path ? { entries } : { entries, refreshLimit };
        }
        if (op === 'mkdir') {
            mkdirSync(target);
            return { ok: true };
        }
        const stat = lstatSync(target);
        if (op === 'stat') {
            return { directory: stat.isDirectory(), mtime: stat.mtimeMs, ctime: stat.ctimeMs, size: stat.size };
        }
        if (op === 'delete' || op === 'rename') {
            const to = op === 'rename' ? resolvePath(request.to) : undefined;
            if (to) {
                if (lstatSync(to, { throwIfNoEntry: false })) {
                    return { error: 'Destination exists.', code: 'EEXIST' };
                }
                renameSync(target, to);
            } else if (stat.isDirectory()) {
                rmdirSync(target);
            } else {
                unlinkSync(target);
            }
            if (stat.isDirectory()) {
                for (const [folder, watcher] of [...watchers]) {
                    if (folder !== target && !folder.startsWith(target + sep)) continue;
                    watcher.close();
                    watchers.delete(folder);
                    if (to) {
                        const moved = join(to, relative(target, folder));
                        observe(moved, relative(root, moved).split(sep).join('/'));
                    }
                }
            }
            return { ok: true };
        }
        if (!stat.isFile() || stat.size > binaryLimit) {
            return { error: 'File exceeds the size limit or is not a regular file.', code: 'EFBIG' };
        }
        if (op !== 'filmMedia') return { error: 'Unsupported file operation.' };
        if (request.backup !== undefined) {
            const backup = Buffer.from(request.backup, 'base64');
            if (backup.length > binaryLimit || backup.toString('base64') !== request.backup) return { error: 'Invalid backup.' };
            return filmMedia(dirname(target), backup);
        }
        const bytes = readFileSync(target);
        const revision = Bun.SHA256.hash(bytes, 'hex');
        if (request.revision && request.revision !== revision) return { error: 'Film project changed. Reopen it.', code: 'ESTALE' };
        return filmMedia(dirname(target), bytes);
    }

    return {
        file,
        closeWatchers() {
            for (const watcher of watchers.values()) watcher.close();
            watchers.clear();
        },
        async handle(request: Exclude<Operation, { op: 'language' }>, signal?: AbortSignal): Promise<Reply> {
            try {
                return await execute(request, signal);
            } catch (error) {
                const code =
                    error instanceof Error && 'code' in error && typeof error.code === 'string'
                        ? error.code
                        : undefined;
                return { error: 'Cannot access this path. Check its location and permissions.', code };
            }
        }
    };
}
