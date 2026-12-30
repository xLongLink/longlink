/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import fs from 'fs';
import { test } from 'node:test';
import os from 'os';
import path from 'path';

import { getProductionDependencies } from '../../build/core/dependencies.ts';

test('flattens nested and linked packages and rejects conflicting sources', (t) => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'vscode-package-')));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    function install(folder: string, manifest: object) {
        const dir = path.join(root, 'node_modules', folder);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(manifest));
        return dir;
    }

    const a = install('a', { dependencies: { b: '2' }, optionalDependencies: { missing: '1' } });
    const b = install('a/node_modules/b', { dependencies: { a: '1' } });
    const linked = install('.bun/pkg/node_modules/@scope/pkg', {});
    fs.mkdirSync(path.join(root, 'node_modules/@scope'));
    fs.symlinkSync(linked, path.join(root, 'node_modules/@scope/pkg'), 'junction');
    install('tool', {});

    assert.deepStrictEqual(new Map(getProductionDependencies(root, { a: '1', '@scope/pkg': '1' })),
        new Map([['a', a], ['b', b], ['@scope/pkg', linked]]));
    assert.throws(() => getProductionDependencies(root, { b: '1' }), /Missing dependency b/);
    install('b', { version: '1' });
    assert.throws(() => getProductionDependencies(root, { a: '1', b: '1' }), /Cannot package both .*node_modules\/b/);
});
