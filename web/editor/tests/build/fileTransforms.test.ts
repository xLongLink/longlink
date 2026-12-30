/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { pipeline } from 'node:stream/promises';
import { suite, test } from 'node:test';
import path from 'path';
import { Readable } from 'stream';

import { BuildFile, readFiles, writeFiles } from '../../build/core/buildFiles.ts';
import { filter, rename } from '../../build/core/fileTransforms.ts';

function filterPaths(paths: readonly string[], pattern: string[], options?: { dot?: boolean }): Promise<string[]> {
    const cwd = process.cwd();
    return new Promise((resolve, reject) => {
        const matched: string[] = [];
        Readable.from(paths.map((p) => new BuildFile({ path: path.join(cwd, p), contents: Buffer.alloc(0) })))
            .pipe(filter(pattern, options))
            .on('data', (file: BuildFile) => matched.push(file.relative.replace(/\\/g, '/')))
            .on('end', () => resolve(matched))
            .on('error', reject);
    });
}

suite('package files', () => {
    test('preserves binary bytes and executable permissions while stripping UTF-8 markers', async (t) => {
        const cwd = await mkdtemp(path.join(tmpdir(), 'package-files-'));
        t.after(() => rm(cwd, { recursive: true, force: true }));
        const binary = Buffer.from([0, 255, 254, 128]);
        await writeFile(path.join(cwd, 'asset.bin'), binary);
        await writeFile(path.join(cwd, 'run.sh'), '\uFEFF#!/bin/sh\n', { mode: 0o755 });
        const out = path.join(cwd, 'dist');
        await pipeline(readFiles('*', { cwd }), writeFiles(out));
        assert.deepStrictEqual(await readFile(path.join(out, 'asset.bin')), binary);
        assert.strictEqual(await readFile(path.join(out, 'run.sh'), 'utf8'), '#!/bin/sh\n');
        if (process.platform !== 'win32') {
            assert.strictEqual(
                (await stat(path.join(out, 'run.sh'))).mode & 0o777,
                (await stat(path.join(cwd, 'run.sh'))).mode & 0o777
            );
        }
    });

    test('rejects a renamed output that would overwrite a source outside the destination', async (t) => {
        const cwd = await mkdtemp(path.join(tmpdir(), 'package-files-'));
        t.after(() => rm(cwd, { recursive: true, force: true }));
        await writeFile(path.join(cwd, 'source'), 'original');
        const files = Readable.from([new BuildFile({ cwd, path: 'output', contents: Buffer.from('changed') })]);
        await assert.rejects(pipeline(files, rename('../source'), writeFiles(path.join(cwd, 'dist'))), /outside/);
        assert.strictEqual(await readFile(path.join(cwd, 'source'), 'utf8'), 'original');
    });

    test('reads re-included files once and leaves other exclusions in place', async (t) => {
        const cwd = await mkdtemp(path.join(tmpdir(), 'package-files-'));
        t.after(() => rm(cwd, { recursive: true, force: true }));
        await writeFile(path.join(cwd, 'keep.js'), '');
        await writeFile(path.join(cwd, 'drop.js'), '');
        const files = await readFiles(['*', '!*.js', 'keep.js', 'keep.*'], { cwd }).toArray();
        assert.deepStrictEqual(
            files.map((file: BuildFile) => file.relative),
            ['keep.js']
        );
    });

    test('keeps hidden package assets while excluding matching files and subtrees', async (t) => {
        const cwd = await mkdtemp(path.join(tmpdir(), 'package-files-'));
        t.after(() => rm(cwd, { recursive: true, force: true }));
        await mkdir(path.join(cwd, 'pkg', 'out'), { recursive: true });
        await writeFile(path.join(cwd, 'pkg', 'out', 'test.js'), '');
        await writeFile(path.join(cwd, 'pkg', 'output.txt'), '');
        await writeFile(path.join(cwd, 'pkg', '.config'), '');
        const files = await readFiles(['pkg/**', '!pkg/out*/**'], { cwd, base: 'pkg', dot: true }).toArray();
        assert.deepStrictEqual(
            files.map((file: BuildFile) => file.relative),
            ['.config']
        );
    });

    test('requires each hidden segment to be explicit when filtering without dotfiles', async () => {
        const paths = [
            'src/a.ts',
            '.github/a.ts',
            'src/.github/a.ts',
            'src/.cache/.github/a.ts',
            'src/.github/.cache/a.ts',
            'src/.github/.env'
        ];
        assert.deepStrictEqual(
            await filterPaths(paths, [
                '**/*.ts',
                '**/.github/**',
                '!**/.github/*.ts',
                'src/.github/a.ts',
                '**/.github/.env'
            ]),
            ['src/a.ts', 'src/.github/a.ts', 'src/.github/.env']
        );
    });

    test('applies the patterns in order', async () => {
        const paths = ['a.ts', 'a.md', 'docs/keep.md', 'docs/drop.md', '.github/x.yml'];
        assert.deepStrictEqual(
            {
                ordered: await filterPaths(paths, ['**', '!**/*.md', 'docs/keep.md']),
                negatedFirst: await filterPaths(paths, ['!**/*.md', '**/*.ts']),
                dot: await filterPaths(paths, ['**', '!**/*.md'], { dot: true })
            },
            { ordered: ['a.ts', 'docs/keep.md'], negatedFirst: ['a.ts'], dot: ['a.ts', '.github/x.yml'] }
        );
    });
});
