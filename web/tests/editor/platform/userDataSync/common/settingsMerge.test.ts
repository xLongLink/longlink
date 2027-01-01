/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/tests/editor/core/common/utils.js';

import { addSetting, updateIgnoredSettings } from '@/vs/platform/userDataSync/common/settingsMerge.js';

const formattingOptions = { eol: '\n', insertSpaces: false, tabSize: 4 };

suite('SettingsMerge - Compute Remote Content', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('local content is returned when there are no ignored settings', () => {
        const localContent = stringify({ a: 1, b: 2, c: 3 });
        const remoteContent = stringify({ a: 3, b: 3, d: 4, e: 6 });
        const actual = updateIgnoredSettings(localContent, remoteContent, [], formattingOptions);
        assert.strictEqual(actual, localContent);
    });

    test('when target content is empty', () => {
        const remoteContent = stringify({ a: 3 });
        const actual = updateIgnoredSettings('', remoteContent, ['a'], formattingOptions);
        assert.strictEqual(actual, '');
    });

    test('when source content is empty', () => {
        const localContent = stringify({ a: 3, b: 3 });
        const expected = stringify({ b: 3 });
        const actual = updateIgnoredSettings(localContent, '', ['a'], formattingOptions);
        assert.strictEqual(actual, expected);
    });

    test('ignored settings are not updated from remote content', () => {
        const localContent = stringify({ a: 1, b: 2, c: 3 });
        const remoteContent = stringify({ a: 3, b: 3, d: 4, e: 6 });
        const expected = stringify({ a: 3, b: 2, c: 3 });
        const actual = updateIgnoredSettings(localContent, remoteContent, ['a'], formattingOptions);
        assert.strictEqual(actual, expected);
    });
});

suite('SettingsMerge - Add Setting', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('Insert after a setting without comments', () => {
        const sourceContent = `
{
	"a": 1,
	"b": 2,
	"c": 3
}`;
        const targetContent = `
{
	"a": 2,
	"d": 3
}`;

        const expected = `
{
	"a": 2,
	"b": 2,
	"d": 3
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert after a setting without comments at the end', () => {
        const sourceContent = `
{
	"a": 1,
	"b": 2,
	"c": 3
}`;
        const targetContent = `
{
	"a": 2
}`;

        const expected = `
{
	"a": 2,
	"b": 2
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert between settings without comment', () => {
        const sourceContent = `
{
	"a": 1,
	"b": 2,
	"c": 3
}`;
        const targetContent = `
{
	"a": 1,
	"c": 3
}`;

        const expected = `
{
	"a": 1,
	"b": 2,
	"c": 3
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert between settings and there is a comment in between in source', () => {
        const sourceContent = `
{
	"a": 1,
	// this is comment for b
	"b": 2,
	"c": 3
}`;
        const targetContent = `
{
	"a": 1,
	"c": 3
}`;

        const expected = `
{
	"a": 1,
	"b": 2,
	"c": 3
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert after a setting and after a comment at the end', () => {
        const sourceContent = `
{
	"a": 1,
	// this is comment for b
	"b": 2
}`;
        const targetContent = `
{
	"a": 1
	// this is comment for b
}`;

        const expected = `
{
	"a": 1,
	// this is comment for b
	"b": 2
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert after a setting ending with comma and after a comment at the end', () => {
        const sourceContent = `
{
	"a": 1,
	// this is comment for b
	"b": 2
}`;
        const targetContent = `
{
	"a": 1,
	// this is comment for b
}`;

        const expected = `
{
	"a": 1,
	// this is comment for b
	"b": 2
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert after a comment and there are no settings', () => {
        const sourceContent = `
{
	// this is comment for b
	"b": 2
}`;
        const targetContent = `
{
	// this is comment for b
}`;

        const expected = `
{
	// this is comment for b
	"b": 2
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert after a setting and between a comment and setting', () => {
        const sourceContent = `
{
	"a": 1,
	// this is comment for b
	"b": 2,
	"c": 3
}`;
        const targetContent = `
{
	"a": 1,
	// this is comment for b
	"c": 3
}`;

        const expected = `
{
	"a": 1,
	// this is comment for b
	"b": 2,
	"c": 3
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert after a setting between two comments and there is a setting after', () => {
        const sourceContent = `
{
	"a": 1,
	// this is comment for b
	"b": 2,
	// this is comment for c
	"c": 3
}`;
        const targetContent = `
{
	"a": 1,
	// this is comment for b
	// this is comment for c
	"c": 3
}`;

        const expected = `
{
	"a": 1,
	// this is comment for b
	"b": 2,
	// this is comment for c
	"c": 3
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert after a setting between two comments on the same line and there is a setting after', () => {
        const sourceContent = `
{
	"a": 1,
	/* this is comment for b */
	"b": 2,
	// this is comment for c
	"c": 3
}`;
        const targetContent = `
{
	"a": 1,
	/* this is comment for b */ // this is comment for c
	"c": 3
}`;

        const expected = `
{
	"a": 1,
	/* this is comment for b */
	"b": 2, // this is comment for c
	"c": 3
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert after a setting between two line comments on the same line and there is a setting after', () => {
        const sourceContent = `
{
	"a": 1,
	/* this is comment for b */
	"b": 2,
	// this is comment for c
	"c": 3
}`;
        const targetContent = `
{
	"a": 1,
	// this is comment for b // this is comment for c
	"c": 3
}`;

        const expected = `
{
	"a": 1,
	// this is comment for b // this is comment for c
	"b": 2,
	"c": 3
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert after a setting between two comments and there is no setting after', () => {
        const sourceContent = `
{
	"a": 1,
	// this is comment for b
	"b": 2
	// this is a comment
}`;
        const targetContent = `
{
	"a": 1
	// this is comment for b
	// this is a comment
}`;

        const expected = `
{
	"a": 1,
	// this is comment for b
	"b": 2
	// this is a comment
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert after a setting with comma and between two comments and there is no setting after', () => {
        const sourceContent = `
{
	"a": 1,
	// this is comment for b
	"b": 2
	// this is a comment
}`;
        const targetContent = `
{
	"a": 1,
	// this is comment for b
	// this is a comment
}`;

        const expected = `
{
	"a": 1,
	// this is comment for b
	"b": 2
	// this is a comment
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });
    test('Insert before a setting without comments', () => {
        const sourceContent = `
{
	"a": 1,
	"b": 2,
	"c": 3
}`;
        const targetContent = `
{
	"d": 2,
	"c": 3
}`;

        const expected = `
{
	"d": 2,
	"b": 2,
	"c": 3
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert before a setting without comments at the end', () => {
        const sourceContent = `
{
	"a": 1,
	"b": 2,
	"c": 3
}`;
        const targetContent = `
{
	"c": 3
}`;

        const expected = `
{
	"b": 2,
	"c": 3
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert before a setting with comment', () => {
        const sourceContent = `
{
	"a": 1,
	"b": 2,
	// this is comment for c
	"c": 3
}`;
        const targetContent = `
{
	// this is comment for c
	"c": 3
}`;

        const expected = `
{
	"b": 2,
	// this is comment for c
	"c": 3
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert before a setting and before a comment at the beginning', () => {
        const sourceContent = `
{
	// this is comment for b
	"b": 2,
	"c": 3,
}`;
        const targetContent = `
{
	// this is comment for b
	"c": 3
}`;

        const expected = `
{
	// this is comment for b
	"b": 2,
	"c": 3
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert before a setting ending with comma and before a comment at the begninning', () => {
        const sourceContent = `
{
	// this is comment for b
	"b": 2,
	"c": 3,
}`;
        const targetContent = `
{
	// this is comment for b
	"c": 3,
}`;

        const expected = `
{
	// this is comment for b
	"b": 2,
	"c": 3,
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert before a setting and between a setting and comment', () => {
        const sourceContent = `
{
	"a": 1,
	// this is comment for b
	"b": 2,
	"c": 3
}`;
        const targetContent = `
{
	"d": 1,
	// this is comment for b
	"c": 3
}`;

        const expected = `
{
	"d": 1,
	// this is comment for b
	"b": 2,
	"c": 3
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert before a setting between two comments and there is a setting before', () => {
        const sourceContent = `
{
	"a": 1,
	// this is comment for b
	"b": 2,
	// this is comment for c
	"c": 3
}`;
        const targetContent = `
{
	"d": 1,
	// this is comment for b
	// this is comment for c
	"c": 3
}`;

        const expected = `
{
	"d": 1,
	// this is comment for b
	"b": 2,
	// this is comment for c
	"c": 3
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert before a setting between two comments on the same line and there is a setting before', () => {
        const sourceContent = `
{
	"a": 1,
	/* this is comment for b */
	"b": 2,
	// this is comment for c
	"c": 3
}`;
        const targetContent = `
{
	"d": 1,
	/* this is comment for b */ // this is comment for c
	"c": 3
}`;

        const expected = `
{
	"d": 1,
	/* this is comment for b */
	"b": 2,
	// this is comment for c
	"c": 3
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert before a setting between two line comments on the same line and there is a setting before', () => {
        const sourceContent = `
{
	"a": 1,
	/* this is comment for b */
	"b": 2,
	// this is comment for c
	"c": 3
}`;
        const targetContent = `
{
	"d": 1,
	// this is comment for b // this is comment for c
	"c": 3
}`;

        const expected = `
{
	"d": 1,
	"b": 2,
	// this is comment for b // this is comment for c
	"c": 3
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert before a setting between two comments and there is no setting before', () => {
        const sourceContent = `
{
	// this is comment for b
	"b": 2,
	// this is comment for c
	"c": 1
}`;
        const targetContent = `
{
	// this is comment for b
	// this is comment for c
	"c": 1
}`;

        const expected = `
{
	// this is comment for b
	"b": 2,
	// this is comment for c
	"c": 1
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert before a setting with comma and between two comments and there is no setting before', () => {
        const sourceContent = `
{
	// this is comment for b
	"b": 2,
	// this is comment for c
	"c": 1
}`;
        const targetContent = `
{
	// this is comment for b
	// this is comment for c
	"c": 1,
}`;

        const expected = `
{
	// this is comment for b
	"b": 2,
	// this is comment for c
	"c": 1,
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert after a setting that is of object type', () => {
        const sourceContent = `
{
	"b": {
		"d": 1
	},
	"a": 2,
	"c": 1
}`;
        const targetContent = `
{
	"b": {
		"d": 1
	},
	"c": 1
}`;

        const actual = addSetting('a', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, sourceContent);
    });

    test('Insert after a setting that is of array type', () => {
        const sourceContent = `
{
	"b": [
		1
	],
	"a": 2,
	"c": 1
}`;
        const targetContent = `
{
	"b": [
		1
	],
	"c": 1
}`;

        const actual = addSetting('a', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, sourceContent);
    });

    test('Insert after a comment with comma separator of previous setting and no next nodes ', () => {
        const sourceContent = `
{
	"a": 1
	// this is comment for a
	,
	"b": 2
}`;
        const targetContent = `
{
	"a": 1
	// this is comment for a
	,
}`;

        const expected = `
{
	"a": 1
	// this is comment for a
	,
	"b": 2
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert after a comment with comma separator of previous setting and there is a setting after ', () => {
        const sourceContent = `
{
	"a": 1
	// this is comment for a
	,
	"b": 2,
	"c": 3
}`;
        const targetContent = `
{
	"a": 1
	// this is comment for a
	,
	"c": 3
}`;

        const expected = `
{
	"a": 1
	// this is comment for a
	,
	"b": 2,
	"c": 3
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });

    test('Insert after a comment with comma separator of previous setting and there is a comment after ', () => {
        const sourceContent = `
{
	"a": 1
	// this is comment for a
	,
	"b": 2
	// this is a comment
}`;
        const targetContent = `
{
	"a": 1
	// this is comment for a
	,
	// this is a comment
}`;

        const expected = `
{
	"a": 1
	// this is comment for a
	,
	"b": 2
	// this is a comment
}`;

        const actual = addSetting('b', sourceContent, targetContent, formattingOptions);

        assert.strictEqual(actual, expected);
    });
});

function stringify(value: unknown): string {
    return JSON.stringify(value, null, '\t');
}
