/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as path from 'path';

import { $, stripANSI } from 'bun';

import log, { style } from './log.ts';

const root = path.resolve(import.meta.dirname, '../..');
const timestampRegex = /^\[\d{2}:\d{2}:\d{2}\]\s*/;

interface CompilerOptions {
    emit?: 'compile' | 'transpile';
    outDir?: string;
    quiet?: boolean;
}

export async function runTypeScript(
    projectPath: string,
    taskName: string,
    { emit, outDir, quiet }: CompilerOptions = {}
): Promise<void> {
    const start = Date.now();
    const args = emit
        ? [
              path.resolve(require.resolve('@typescript/native/package.json'), '../bin/tsc'),
              '--pretty',
              'false',
              '--inlineSources'
          ]
        : ['check', '--no-script', '--no-pretty', '--incremental'];
    if (emit === 'transpile') {
        args.push('--noCheck', '--sourceMap', 'false', '--inlineSourceMap', '--declaration', 'false');
    } else if (emit === 'compile') {
        args.push('--sourceMap', '--incremental');
    }
    if (outDir) {
        args.push('--outDir', outDir);
    }
    const result = await $`${process.execPath} ${args} --project ${projectPath}`.cwd(root).quiet().nothrow();
    const lines = stripANSI(`${result.text()}\n${result.stderr.toString()}`)
        .split(/\r?\n/)
        .map((line) => line.trim().replace(timestampRegex, ''))
        .filter((line) => line && !line.startsWith('✓ No type errors'));

    if (!quiet || result.exitCode !== 0 || lines.length) {
        log(`${style('green', taskName)} ${path.relative(root, projectPath)}: ${Date.now() - start}ms`);
        for (const line of lines) {
            log(line);
        }
    }
    if (result.exitCode !== 0) {
        throw new Error(
            `${emit ? 'tsgo' : 'bun check'} exited with code ${result.exitCode} for ${projectPath}\n${lines.join('\n')}`
        );
    }
}
