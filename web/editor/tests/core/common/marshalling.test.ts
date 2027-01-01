/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'assert';

import { parse, parseCommandArguments, stringify } from '@/vs/base/common/marshalling.js';
import { URI } from '@/vs/base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/editor/tests/core/common/utils.js';

suite('Marshalling', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('RegExp', () => {
        const value = /foo/gim;
        const raw = stringify(value);
        const clone = parse(raw);
        assert.ok(clone instanceof RegExp);

        assert.strictEqual(value.source, clone.source);
        assert.strictEqual(value.global, clone.global);
        assert.strictEqual(value.ignoreCase, clone.ignoreCase);
        assert.strictEqual(value.multiline, clone.multiline);
    });

    test('URI', () => {
        const value = URI.from({
            scheme: 'file',
            authority: 'server',
            path: '/shares/c#files',
            query: 'q',
            fragment: 'f'
        });
        const raw = stringify(value);
        const clone = parse(raw);
        assert.ok(clone instanceof URI);

        assert.strictEqual(value.scheme, clone.scheme);
        assert.strictEqual(value.authority, clone.authority);
        assert.strictEqual(value.path, clone.path);
        assert.strictEqual(value.query, clone.query);
        assert.strictEqual(value.fragment, clone.fragment);
    });

    test('Bug 16793:# in folder name => mirror models get out of sync', () => {
        const uri1 = URI.file('C:\\C#\\file.txt');
        const clone = parse(stringify(uri1));
        assert.ok(clone instanceof URI);
        assert.strictEqual(clone.toString(), uri1.toString());
    });

    test('command queries revive encoded values and tolerate literal percentages', () => {
        const uri = URI.file('/test');
        const [argument] = parseCommandArguments(encodeURIComponent(stringify(uri)));
        assert.ok(argument instanceof URI);
        assert.strictEqual(argument.toString(), uri.toString());
        assert.deepStrictEqual(parseCommandArguments('["50%", false]'), ['50%', false]);
        assert.deepStrictEqual(parseCommandArguments('%bad'), []);
    });
});
