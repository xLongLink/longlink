import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { suite, test } from 'node:test';

import * as words from '../utils/strings.js';

suite('HTML Language Configuration', () => {
    const config: unknown = JSON.parse(
        fs.readFileSync(
            path.join(
                import.meta.dirname,
                '../../../../../src/vs/workbench/services/language/media/html/language-configuration.json'
            ),
            'utf8'
        )
    );

    assert.ok(
        config &&
            typeof config === 'object' &&
            'wordPattern' in config &&
            'onEnterRules' in config &&
            Array.isArray(config.onEnterRules)
    );

    function createRegex(str: unknown): RegExp {
        if (typeof str === 'string') {
            return new RegExp(str, 'g');
        }
        assert.ok(str && typeof str === 'object' && 'pattern' in str && typeof str.pattern === 'string');
        const flags = 'flags' in str ? str.flags : undefined;
        assert.ok(flags === undefined || typeof flags === 'string');
        return new RegExp(str.pattern, flags);
    }

    const wordRegex = createRegex(config.wordPattern);

    function assertWord(value: string, expected: string): void {
        const offset = value.indexOf('|');
        value = value.substr(0, offset) + value.substring(offset + 1);

        const actualRange = words.getWordAtText(value, offset, wordRegex);
        assert.ok(actualRange.start <= offset);
        assert.ok(actualRange.start + actualRange.length >= offset);
        assert.strictEqual(value.substr(actualRange.start, actualRange.length), expected);
    }

    test('Words Basic', function () {
        assertWord('|var x1 = new F<A>(a, b);', 'var');
        assertWord('v|ar x1 = new F<A>(a, b);', 'var');
        assertWord('var| x1 = new F<A>(a, b);', 'var');
        assertWord('var |x1 = new F<A>(a, b);', 'x1');
        assertWord('var x1| = new F<A>(a, b);', 'x1');
        assertWord('var x1 = new |F<A>(a, b);', 'F');
        assertWord('var x1 = new F<|A>(a, b);', 'A');
        assertWord('var x1 = new F<A>(|a, b);', 'a');
        assertWord('var x1 = new F<A>(a, b|);', 'b');
        assertWord('var x1 = new F<A>(a, b)|;', '');
        assertWord('var x1 = new F<A>(a, b)|;|', '');
        assertWord('var x1 = |  new F<A>(a, b)|;|', '');
    });

    test('Words Multiline', function () {
        assertWord('console.log("hello");\n|var x1 = new F<A>(a, b);', 'var');
        assertWord('console.log("hello");\n|\nvar x1 = new F<A>(a, b);', '');
        assertWord('console.log("hello");\n\r |var x1 = new F<A>(a, b);', 'var');
    });

    const onEnterBeforeRules = config.onEnterRules.map((r: unknown) => {
        assert.ok(r && typeof r === 'object' && 'beforeText' in r);
        return createRegex(r.beforeText);
    });

    function assertBeforeRule(text: string, expectedMatch: boolean): void {
        for (const reg of onEnterBeforeRules) {
            const start = new Date().getTime();
            assert.strictEqual(reg.test(text), expectedMatch);
            const totalTime = new Date().getTime() - start;
            assert.ok(totalTime < 200, `Evaluation of ${reg.source} on ${text} took ${totalTime}ms]`);
        }
    }

    test('OnEnter Before', function () {
        assertBeforeRule('<button attr1=val1 attr2=val2', false);
        assertBeforeRule('<button attr1=val1 attr2=val2>', true);
        assertBeforeRule('<button attr1=\'val1\' attr2="val2">', true);
        assertBeforeRule('<button attr1=val1 attr2=val2></button>', false);
    });
});
