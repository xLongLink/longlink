/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import * as fs from 'fs';
import { suite, test } from 'node:test';
import * as path from 'path';
import * as vm from 'vm';

import { serializeNlsData } from '@web/scripts/editor/core/nls/nlsMessages.ts';
import { createNLSCollector, finalizeNLS } from '@web/scripts/editor/workbench/nls-plugin.ts';

suite('NLS JavaScript messages', () => {
    test('serialization preserves every UTF-16 code unit and missing translations', () => {
        const allCodeUnits = Array.from({ length: 0x10000 }, (_, codeUnit) => String.fromCharCode(codeUnit)).join('');
        const messages = Object.freeze([allCodeUnits, '\ud83d\ude80', '\\u2026', undefined]);
        const serialized = serializeNlsData(messages);

        assert.deepStrictEqual(
            { ascii: !/\P{ASCII}/u.test(serialized), messages: JSON.parse(serialized) as unknown },
            { ascii: true, messages: [allCodeUnits, '\ud83d\ude80', '\\u2026', null] }
        );
    });

    test('serialization preserves language identifiers', () => {
        const languages = ['', 'zh-tw', '\u00e9\u2026\ud83d\ude80'];
        assert.deepStrictEqual(
            languages.map((language) => {
                const serialized = serializeNlsData(language);
                return { ascii: !/\P{ASCII}/u.test(serialized), language: JSON.parse(serialized) as unknown };
            }),
            languages.map((language) => ({ ascii: true, language }))
        );
    });

    test('finalizeNLS writes only ASCII JavaScript with messages indexed by module and key', async (t) => {
        const buildDir = path.resolve(import.meta.dirname, '..', '..', '..', '.build');
        await fs.promises.mkdir(buildDir, { recursive: true });
        const directory = await fs.promises.mkdtemp(path.join(buildDir, 'nls-messages-test-'));
        t.after(() => fs.promises.rm(directory, { recursive: true, force: true }));

        const messages = [
            'ASCII "quotes" \\ \n',
            '\u00e9 \u2026 \u65e5\u672c\u8a9e',
            '\ud83d\ude80 \u2028\u2029',
            '\ud800'
        ];
        const collector = createNLSCollector();
        collector.set('last', { moduleId: 'b', key: 'z', message: messages[3] });
        collector.set('second', { moduleId: 'a', key: 'z', message: messages[1] });
        collector.set('third', { moduleId: 'b', key: 'a', message: messages[2] });
        collector.set('first', { moduleId: 'a', key: 'a', message: messages[0] });

        const indexes = await finalizeNLS(collector, directory);
        const javascript = await fs.promises.readFile(path.join(directory, 'nls.messages.js'), 'utf8');
        const context = { _VSCODE_NLS_MESSAGES: [] as string[] };
        vm.runInNewContext(javascript, context);

        assert.deepStrictEqual(await fs.promises.readdir(directory), ['nls.messages.js']);
        assert.doesNotMatch(javascript, /\P{ASCII}/u);
        assert.deepStrictEqual(Array.from(context._VSCODE_NLS_MESSAGES), messages);
        assert.deepStrictEqual(Object.fromEntries(indexes), { first: 0, second: 1, third: 2, last: 3 });
    });
});
