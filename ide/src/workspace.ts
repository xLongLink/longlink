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

const binaryLimit = 16 * 1024 * 1024;
const textLimit = 1024 * 1024;
const refreshLimit = 32;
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

    function write(target: string, bytes: Buffer, mode: number | undefined) {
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
        return { revision: Bun.SHA256.hash(bytes, 'hex') };
    }

    function list(path: string, target: string) {
        const entries = readdirSync(target, { withFileTypes: true })
            .filter((item) => item.isFile() || item.isDirectory());
        observe(target, path);
        return entries;
    }

    function execute(request: Operation): Reply | Promise<Reply> {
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
        const target = resolvePath(path);
        if (op === 'git' || op === 'status' || op === 'stage' || op === 'unstage') {
            return git(root, request);
        }
        if (op === 'search') {
            return search(target, request);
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
        if (op === 'write' || op === 'put') {
            const data = Buffer.from(request.data, 'base64');
            if (data.length > binaryLimit || data.toString('base64') !== request.data) {
                return { error: 'Invalid or oversized file.' };
            }
            const create = op === 'put' ? request.create : request.revision === null;
            const overwrite = op === 'put' ? request.overwrite : request.revision !== null;
            const stat = lstatSync(target, { throwIfNoEntry: false });
            if (!stat) {
                if (!create || (overwrite && request.revision != null)) return { error: 'File missing.', code: 'ENOENT' };
                return write(target, data, undefined);
            }
            if (!overwrite) return { error: 'File already exists.', code: 'EEXIST' };
            if (!stat.isFile() || stat.size > binaryLimit) {
                return { error: 'Invalid or oversized file.' };
            }
            if (request.revision != null && Bun.SHA256.hash(readFileSync(target), 'hex') !== request.revision) {
                return { error: 'File changed on disk. Compare your edits before saving.', code: 'ESTALE' };
            }
            return write(target, data, stat.mode);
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
        const binary = op === 'revision' || op === 'bytes' || op === 'importSpreadsheet' || op === 'filmMedia';
        if (!stat.isFile() || stat.size > (binary ? binaryLimit : textLimit)) {
            return { error: 'File exceeds the size limit or is not a regular file.', code: 'EFBIG' };
        }
        if (op === 'filmMedia' && request.backup !== undefined) {
            const backup = Buffer.from(request.backup, 'base64');
            if (backup.length > binaryLimit || backup.toString('base64') !== request.backup) return { error: 'Invalid backup.' };
            return filmMedia(dirname(target), backup);
        }
        const bytes = readFileSync(target);
        const revision = Bun.SHA256.hash(bytes, 'hex');
        if (op === 'filmMedia') {
            if (request.revision && request.revision !== revision) return { error: 'Film project changed. Reopen it.', code: 'ESTALE' };
            return filmMedia(dirname(target), bytes);
        }
        if (op === 'importSpreadsheet') {
            return importSpreadsheet(path, bytes, revision, binaryLimit);
        }
        if (op === 'revision') return { revision };
        if (op === 'bytes') {
            return { data: bytes.toString('base64'), revision };
        }
        if (op === 'save' && request.revision !== revision) {
            return { error: 'File changed on disk. Compare your edits before saving.', code: 'ESTALE' };
        }
        const text = bytes.toString('utf8');
        if (text.includes('\0') || !Buffer.from(text).equals(bytes)) {
            return { error: 'This file is not UTF-8 text.' };
        }
        if (op === 'save') {
            if (Buffer.byteLength(request.text) > textLimit || request.text.includes('\0')) {
                return { error: 'Only UTF-8 text up to 1 MiB can be saved.' };
            }
            return { text: request.text, ...write(target, Buffer.from(request.text), stat.mode) };
        }
        return { text, revision };
    }

    return {
        closeWatchers() {
            for (const watcher of watchers.values()) watcher.close();
            watchers.clear();
        },
        async handle(request: Operation): Promise<Reply> {
            try {
                return await execute(request);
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
