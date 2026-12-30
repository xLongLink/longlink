import { lstatSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

import type { Reply } from './protocol';

function field(value: unknown, ...keys: string[]): unknown {
    for (const key of keys) {
        if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) return;
        value = Reflect.get(value, key);
    }
    return value;
}

export function filmMedia(folder: string, bytes: Buffer): Reply {
    if (!bytes.length) return { clips: [] };
    let doc: unknown;
    try {
        doc = JSON.parse(bytes.toString('utf8'));
    } catch {
        return { error: 'Invalid FilmCraft project.' };
    }
    const items = field(doc, 'project', 'items');
    if (!items || typeof items !== 'object') return { clips: [] };
    const names = new Set<string>();
    for (const item of Object.values(items)) {
        const path = field(item, 'kind', 'Media', 'media', 'File', 'path');
        if (typeof path === 'string' && /^\/[^/\\:\0]+\.(mp4|m4v|mov|mkv|webm|avi|mxf|mts|m2ts|m2t|mpg|mpeg|vob|tod|m2v|m1v|mpv|3gp|y4m|apv)$/i.test(path)) {
            names.add(path.slice(1));
        }
    }
    return { clips: [...names].filter(name => lstatSync(join(folder, name), { throwIfNoEntry: false })?.isFile()) };
}

export async function importSpreadsheet(path: string, bytes: Buffer, revision: string, limit: number): Promise<Reply> {
    const engine = Bun.env.VSWORK_GRIDCRAFT;
    const format = extname(path).toLowerCase();
    if (!engine || !['.csv', '.tsv', '.xls', '.xlsb', '.xlsm', '.ods', '.slk'].includes(format)) {
        return { error: 'Unsupported spreadsheet import.' };
    }
    const cwd = await mkdtemp(join(tmpdir(), 'vswork-gridcraft-'));
    try {
        const input = `source${format}`;
        await writeFile(join(cwd, input), bytes);
        const child = Bun.spawn([engine, 'convert', input, 'document.xlsx'], {
            cwd,
            env: { HOME: cwd },
            stdin: 'ignore',
            stdout: 'ignore',
            stderr: 'ignore',
            timeout: 10000,
            killSignal: 'SIGKILL'
        });
        const output = Bun.file(join(cwd, 'document.xlsx'));
        if ((await child.exited) !== 0 || !output.size || output.size > limit) {
            return { error: 'GridCraft could not import this spreadsheet within the workspace limits.' };
        }
        return { data: (await output.bytes()).toBase64(), revision };
    } finally {
        await rm(cwd, { recursive: true, force: true });
    }
}
