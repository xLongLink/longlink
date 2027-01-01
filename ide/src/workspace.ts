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
import { basename, dirname, join, relative, sep } from 'node:path';
import { parse } from 'jsonc-parser';

import { filmMedia, importDocument } from './artcraft';
import { parseConflicts } from './conflicts';
import { detect } from './detection';
import { git } from './git';
import type { FileChange, Operation, Reply } from './protocol';
import { search } from './search';

export const binaryLimit = 16 * 1024 * 1024;
const watchLimit = 512;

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

export function createWorkspace(root: string, notify?: (change: FileChange) => void) {
    const watchers = new Map<string, { watcher: FSWatcher; names: Set<string> }>();

    function observe(folder: string, path: string, names: Set<string>) {
        if (!notify || watchers.has(folder) || watchers.size >= watchLimit) {
            return;
        }
        try {
            const watcher = watch(folder, (_, name) => {
                if (watchers.get(folder)?.watcher !== watcher || !name || name.startsWith('.vswork-')) {
                    return;
                }
                const changed = path ? `${path}/${name}` : name;
                try {
                    const info = lstatSync(join(folder, name), { throwIfNoEntry: false });
                    const exists = info?.isFile() || info?.isDirectory();
                    const kind = !exists ? 'deleted' : names.has(name) ? 'updated' : 'added';
                    if (exists) names.add(name);
                    else names.delete(name);
                    notify({ changed, kind });
                } catch {
                    // A watched directory may have been moved or unmounted.
                    remove();
                }
            });
            const remove = () => {
                watcher.close();
                if (watchers.get(folder)?.watcher === watcher) watchers.delete(folder);
            };
            watcher.on('error', remove);
            watchers.set(folder, { watcher, names });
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
        const media = params.has('filmMedia');
        if (req.method !== 'GET' && req.method !== (media ? 'POST' : 'PUT')) return fail(405, 'Unsupported file operation.');
        try {
            const data = req.method === 'GET' ? undefined : await req.bytes();
            const target = resolvePath(path);
            const stat = lstatSync(target, { throwIfNoEntry: false });
            if (stat && (!stat.isFile() || stat.size > binaryLimit)) return fail(413, 'Invalid or oversized file.', 'EFBIG');
            if (media) {
                if (!stat) return fail(404, 'File missing.', 'ENOENT');
                const bytes = data ? Buffer.from(data.buffer, data.byteOffset, data.byteLength) : readFileSync(target);
                const revision = req.headers.get('If-Match');
                if (revision && revision !== `"${Bun.SHA256.hash(bytes, 'hex')}"`) {
                    return fail(412, 'Film project changed. Reopen it.', 'ESTALE');
                }
                const result = filmMedia(dirname(target), bytes);
                return Response.json(result, { status: 'error' in result ? 422 : 200, headers });
            }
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
            const result = params.has('import')
                ? await importDocument(path, source, binaryLimit)
                : { data: source };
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
        if (!watchers.has(target)) observe(target, path, new Set(entries.map(item => item.name)));
        return entries;
    }

    function refresh(request: Extract<Operation, { op: 'refresh' }>): Reply {
        const parent = (path: string) => path.substring(0, path.lastIndexOf('/'));
        const known = new Set(request.known);
        const read = new Set(request.read);
        const folders = new Set(['', ...request.listed, ...request.read.map(parent)]);
        if (folders.size > watchLimit) return { error: 'Too many watched folders.', code: 'EFBIG' };
        const current = new Set<string>();
        const missing = new Set<string>();
        let size = 0;
        for (const path of folders) {
            try {
                for (const entry of list(path, resolvePath(path))) {
                    const child = path ? `${path}/${entry.name}` : entry.name;
                    size += Buffer.byteLength(child) + 3;
                    if (size > binaryLimit) return { error: 'Directory listings too large.', code: 'EFBIG' };
                    current.add(child);
                }
            } catch (error) {
                if (!(error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR'))) throw error;
                missing.add(path);
            }
        }
        const added: string[] = [];
        const updated: string[] = [];
        const replaced: string[] = [];
        for (const path of current) {
            if (missing.has(path)) replaced.push(path);
            if (!known.has(path)) added.push(path);
            else if (read.has(path) || missing.has(path)) updated.push(path);
        }
        const deleted = request.known.filter(path => path && (folders.has(parent(path)) || missing.has(path)) && !current.has(path));
        return { added, updated, deleted, replaced };
    }

    function execute(request: Exclude<Operation, { op: 'language' }>, signal?: AbortSignal): Reply | Promise<Reply> {
        if (request.op === 'refresh') return refresh(request);
        if (request.op === 'detect') return detect(request.sample);
        if (request.op === 'conflicts') return { conflicts: parseConflicts(request.markers) };
        const { path, op } = request;
        if (op === 'packages') {
            const lock = resolvePath(path ? `${path}/package-lock.json` : 'package-lock.json');
            return { packages: lockedPackages(lock) };
        }
        const target = resolvePath(path);
        if (op === 'configuration') {
            const configuration: Extract<Reply, { configuration: unknown }>['configuration'] = {};
            if (basename(target) !== '.vscode') return { error: 'Invalid configuration folder.' };
            if (!lstatSync(target, { throwIfNoEntry: false })?.isDirectory()) return { configuration };
            const entries = list(path, target);
            for (const key of ['settings', 'tasks', 'launch', 'mcp']) {
                const name = `${key}.json`;
                if (!entries.some(entry => entry.name === name && entry.isFile())) continue;
                const file = resolvePath(`${path}/${name}`);
                if (lstatSync(file).size > binaryLimit) continue;
                const bytes = readFileSync(file);
                const raw: unknown = parse(bytes.toString('utf8').replace(/^\uFEFF/, ''), [], { allowTrailingComma: true });
                const values = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
                configuration[key] = { values, revision: Bun.SHA256.hash(bytes, 'hex') };
            }
            return { configuration };
        }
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
            return { entries };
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
                for (const [folder, { watcher, names }] of [...watchers]) {
                    if (folder !== target && !folder.startsWith(target + sep)) continue;
                    watcher.close();
                    watchers.delete(folder);
                    if (to) {
                        const moved = join(to, relative(target, folder));
                        observe(moved, relative(root, moved).split(sep).join('/'), names);
                    }
                }
            }
            return { ok: true };
        }
        return { error: 'Unsupported file operation.' };
    }

    return {
        file,
        taskDirectory(cwd: string) {
            const folder = `/${basename(root)}`;
            if (cwd === folder || cwd === '.' || !cwd) return root;
            const path = cwd.startsWith(folder + '/') ? cwd.slice(folder.length + 1) : cwd;
            if (path.startsWith('/')) throw new Error('Invalid task directory.');
            const target = resolvePath(path.replace(/^\.\//, '').replace(/\/$/, ''));
            if (!lstatSync(target).isDirectory()) throw new Error('Invalid task directory.');
            return target;
        },
        closeWatchers() {
            for (const { watcher } of watchers.values()) watcher.close();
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
