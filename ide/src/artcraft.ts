import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

import type { Reply } from './protocol';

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
