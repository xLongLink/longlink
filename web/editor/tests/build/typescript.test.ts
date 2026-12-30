/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, before, suite, test } from 'node:test';

import { runTypeScript } from '../../build/core/typescript.ts';

suite('TypeScript projects', () => {
    let root: string;
    let project: string;

    before(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), 'typescript project-'));
        project = path.join(root, 'tsconfig.json');
        await fs.writeFile(
            project,
            JSON.stringify({ compilerOptions: { types: [], target: 'es2024' }, files: ['entry.ts'] })
        );
        await fs.writeFile(path.join(root, 'entry.ts'), 'export const value = 1;');
    });

    after(async () => {
        await fs.rm(root, { recursive: true, force: true });
    });

    test('only explicit emission updates the compiler cache and writes JavaScript with embedded sources', async () => {
        const cache = path.join(root, 'tsconfig.tsbuildinfo');
        await fs.writeFile(cache, 'existing cache');
        await runTypeScript(project, 'test');
        assert.equal(await fs.readFile(cache, 'utf8'), 'existing cache');
        await assert.rejects(fs.access(path.join(root, 'entry.js')), { code: 'ENOENT' });
        await runTypeScript(project, 'test', { emit: 'compile' });
        assert.notEqual(await fs.readFile(cache, 'utf8'), 'existing cache');
        assert.match(await fs.readFile(path.join(root, 'entry.js'), 'utf8'), /sourceMappingURL=entry\.js\.map/);
        const map = JSON.parse(
            await fs.readFile(path.join(root, 'entry.js.map'), 'utf8')
        ) as import('node:module').SourceMapPayload;
        assert.deepStrictEqual(map.sourcesContent, ['export const value = 1;']);
    });

    test('rejects failed compiler runs', async () => {
        await assert.rejects(runTypeScript(path.join(root, 'missing.json'), 'test'), /bun check exited with code/);
    });
});
