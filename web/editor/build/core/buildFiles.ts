/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { chmod, mkdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';

import type { RawSourceMap } from 'source-map';

import { createGlobFilter } from './glob.ts';
import { UTF8_BOM } from './transpile.ts';

interface FileData {
    path: string;
    contents: Buffer;
    base?: string;
    cwd?: string;
    mode?: number;
    mtime?: Date;
}

export class BuildFile {
    path: string;
    contents: Buffer;
    readonly base: string;
    readonly cwd: string;
    mode: number;
    readonly mtime?: Date;
    sourceMap?: RawSourceMap;

    constructor(data: FileData) {
        this.cwd = data.cwd ?? process.cwd();
        this.base = path.resolve(this.cwd, data.base ?? '.');
        this.path = path.resolve(this.cwd, data.path);
        this.contents = data.contents;
        this.mode = data.mode ?? 0o666 & ~process.umask();
        this.mtime = data.mtime;
    }

    get relative() {
        return path.relative(this.base, this.path);
    }

    get basename() {
        return path.basename(this.path);
    }
}

interface ReadOptions {
    cwd?: string;
    base?: string;
    dot?: boolean;
    allowEmpty?: boolean;
}

function* matches(pattern: string, cwd: string, dot: boolean, exclude: string[]) {
    const entries = new Bun.Glob(pattern).scanSync({ cwd, dot, followSymlinks: true });
    // A trailing /** also excludes the matching path itself.
    const excluded = createGlobFilter(exclude.flatMap((p) => (p.endsWith('/**') ? [p, p.slice(0, -3)] : [p])));
    for (const entry of entries) {
        if (!excluded(entry.replaceAll('\\', '/'))) yield entry;
    }
}

function* inputs(patterns: string[], { cwd = process.cwd(), base, dot = false, allowEmpty }: ReadOptions) {
    const seen = new Set<string>();
    for (const [index, pattern] of patterns.entries()) {
        if (pattern.startsWith('!')) {
            continue;
        }
        const exclude = patterns
            .slice(index + 1)
            .filter((p) => p.startsWith('!'))
            .map((p) => p.slice(1).replaceAll('\\', '/'));
        let found = false;
        for (const match of matches(pattern.replaceAll('\\', '/'), cwd, dot, exclude)) {
            found = true;
            const file = path.resolve(cwd, match);
            if (!seen.has(file)) {
                seen.add(file);
                yield { cwd, base: base ?? path.dirname(file), path: file };
            }
        }
        if (!found && !allowEmpty && !/[*?[{(]/.test(pattern) && !exclude.some((p) => path.matchesGlob(pattern, p))) {
            throw new Error(`Missing build input: ${pattern}`);
        }
    }
}

export function readFiles(patterns: string | string[], options: ReadOptions = {}) {
    const files = inputs(typeof patterns === 'string' ? [patterns] : patterns, options);
    return Readable.from(files).map(readBuildFile, { concurrency: 16 });
}

async function readBuildFile(file: Pick<FileData, 'path' | 'base' | 'cwd'>) {
    const [data, metadata] = await Promise.all([readFile(file.path), stat(file.path)]);
    const contents = data.subarray(0, UTF8_BOM.length).equals(UTF8_BOM) ? data.subarray(UTF8_BOM.length) : data;
    return new BuildFile({ ...file, contents, mode: metadata.mode & 0o7777, mtime: metadata.mtime });
}

export function writeFiles(directory: string, mode?: number) {
    const root = path.resolve(directory);
    async function save(file: BuildFile) {
        const relative = file.relative;
        if (path.isAbsolute(relative) || relative === '..' || relative.startsWith(`..${path.sep}`)) {
            throw new Error(`Build output outside ${root}: ${relative}`);
        }
        const target = path.join(root, relative);
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, file.contents);
        if (file.mtime) {
            await utimes(target, file.mtime, file.mtime);
        }
        await chmod(target, mode ?? file.mode);
    }
    return new Transform({
        objectMode: true,
        transform(file: BuildFile, _encoding, done) {
            save(file).then(() => done(), done);
        }
    });
}

export function removeOutput(dir: string) {
    return rm(dir, { recursive: true, force: true, maxRetries: 5 });
}
