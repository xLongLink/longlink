import { lstatSync, realpathSync } from 'node:fs';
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

const converters = new Map<string, { engine: string; output: string }>();
for (const [engine, output, formats] of [
    [Bun.env.VSWORK_GRIDCRAFT, 'xlsx', ['csv', 'tsv', 'xls', 'xlsb', 'xlsm', 'ods', 'slk']],
    [Bun.env.VSWORK_WORDCRAFT, 'docx', ['doc']],
    [Bun.env.VSWORK_DECKCRAFT, 'pptx', ['deckcraft']],
    [Bun.env.VSWORK_CADCRAFT, 'dxf', ['dwg']]
] as const) {
    if (!engine) continue;
    const converter = { engine: realpathSync(engine), output };
    for (const format of formats) converters.set(format, converter);
}

export const importFormats = [...converters.keys()];

export async function importDocument(path: string, bytes: Buffer, limit: number) {
    const format = extname(path).slice(1).toLowerCase();
    const converter = converters.get(format);
    if (!converter) {
        return { error: 'Unsupported document import.' };
    }
    const cwd = await mkdtemp(join(tmpdir(), 'vswork-artcraft-'));
    try {
        const input = `source.${format}`;
        const target = `document.${converter.output}`;
        await writeFile(join(cwd, input), bytes);
        const child = Bun.spawn([converter.engine, 'convert', input, target], {
            cwd,
            env: { HOME: cwd },
            stdin: 'ignore',
            stdout: 'ignore',
            stderr: 'ignore',
            timeout: 10000,
            killSignal: 'SIGKILL'
        });
        const output = join(cwd, target);
        const stat = (await child.exited) === 0 && lstatSync(output, { throwIfNoEntry: false });
        if (!stat || !stat.isFile() || !stat.size || stat.size > limit) {
            return { error: 'ArtCraft could not import this document within the workspace limits.' };
        }
        return { data: await Bun.file(output).bytes() };
    } finally {
        await rm(cwd, { recursive: true, force: true });
    }
}
