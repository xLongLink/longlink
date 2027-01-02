/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import * as fs from 'fs';
import { suite, test } from 'node:test';
import * as os from 'os';
import * as path from 'path';

import { analyzeLocalizeCalls } from '@web/scripts/editor/core/nls/nls-analysis.ts';
import { createNLSCollector, finalizeNLS, nlsPlugin, postProcessNLS } from '@web/scripts/editor/workbench/nls-plugin.ts';
import { compileLocalizedScripts } from '@web/scripts/editor/workbench/standalone.ts';

suite('NLS plugin', () => {
    test('distinguishes aliased and namespace calls from shadowed names', () => {
        const calls = analyzeLocalizeCalls(`
			import { localize as text } from './nls.js';
			import * as messages from './nls';
			import legacy = require('vs/nls');
			text('a', 'First');
			messages.localize2('b', 'Second');
			legacy.localize('c', 'Third');
			function shadow(text: Function, messages: any) {
				text('ignored', 'Other');
				messages.localize2('ignored', 'Other');
			}
		`);
        assert.deepStrictEqual(
            calls.map((call) => [call.name, call.key]),
            [['localize', 'a'], ['localize2', 'b'], ['localize', 'c']]
        );
    });

    test('extracts object keys and rejects executable comments and messages', () => {
        const prefix = `import { localize } from "./nls.js";`;
        const [call] = analyzeLocalizeCalls(
            prefix + "localize({key: `save`, comment: ['line\\nbreak']}, 'Save');"
        );
        assert.strictEqual(call.key, 'save');
        assert.throws(
            () => analyzeLocalizeCalls(prefix + "localize({key: 'save', comment: [getComment()]}, 'Save');"),
            /literal/
        );
        assert.throws(() => analyzeLocalizeCalls(prefix + "localize('save', getMessage());"), /literal/);
    });

    test('preserves imported binary assets byte for byte', async () => {
        const bytes = new Uint8Array([0, 255, 128, 42]);

        const outputs = await compileLocalizedScripts('out', {
            entrypoints: ['./entry.ts'],
            files: {
                './entry.ts': "export { default } from './data.bin';",
                './data.bin': bytes
            }
        });

        const asset = outputs.find((output) => output.path.endsWith('.bin'));
        assert.deepStrictEqual(asset?.contents, bytes);
    });

    test('minified calls use sorted message indices and preserve only localize2 defaults', async () => {
        const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'nls-test-'));
        try {
            const entry = path.join(root, 'entry.ts');
            const outDir = path.join(root, 'out');
            await Bun.write(path.join(root, 'nls.ts'), `
                export function localize(...args) { return args; }
                export { localize as localize2 };
            `);
            await Bun.write(entry, [
                "import { localize, localize2 } from './nls';",
                "export const messages = [localize('zoom%', /* default */",
                "    'Last\\'s {0}\\nline', localize2({",
                "    key: 'a', comment: ['First item']",
                "}, 'First\\nitem')), localize('b', `Second",
                "line`)];",
                'export function computeResult(x: number) { return x * 42; }'
            ].join('\r\n'));
            const collector = createNLSCollector();
            const [bundle] = await compileLocalizedScripts(outDir, {
                root,
                target: 'browser',
                minify: true,
                entrypoints: [entry],
                plugins: [nlsPlugin({ baseDir: root, collector })]
            });
            assert.ok(typeof bundle.contents === 'string');
            assert.match(bundle.contents, /^\/\*![\s\S]*?Copyright \(C\) Microsoft Corporation/);
            assert.ok(bundle.contents.includes('%%NLS:'));
            assert.doesNotMatch(bundle.contents, /Last|Second/);
            const indexMap = await finalizeNLS(collector, outDir);
            const messages = await Bun.file(path.join(outDir, 'nls.messages.js')).text();
            assert.ok(messages.endsWith(`=${JSON.stringify(['First\nitem', 'Second\nline', "Last's {0}\nline"])};`));
            await Bun.write(bundle.path, postProcessNLS(bundle.contents, indexMap));
            const result = await import(bundle.path);

            assert.deepStrictEqual(result.messages, [[2, null, [0, 'First\nitem']], [1, null]]);
            assert.strictEqual(result.computeResult(2), 84);
        } finally {
            await fs.promises.rm(root, { recursive: true, force: true });
        }
    });
});
