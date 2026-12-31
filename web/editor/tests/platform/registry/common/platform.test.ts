/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { Registry } from '../../../../../src/vs/platform/registry/common/platform.js';

suite('Platform / Registry', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('registry - api', function () {
        assert.strictEqual(typeof Registry.add, 'function');
        assert.strictEqual(typeof Registry.as, 'function');
        assert.strictEqual(typeof Registry.knows, 'function');
    });

    test('registry - mixin', function () {
        Registry.add('foo', { bar: true });

        assert.ok(Registry.knows('foo'));
        assert.strictEqual(Registry.as<{ bar: boolean }>('foo').bar, true);
    });

    test('registry - knows, as', function () {
        const ext = {};

        Registry.add('knows,as', ext);

        assert.ok(Registry.knows('knows,as'));
        assert.ok(!Registry.knows('knows,as1234'));

        assert.ok(Registry.as('knows,as') === ext);
        assert.ok(Registry.as('knows,as1234') === null);
    });

    test('registry - mixin, fails on duplicate ids', function () {
        Registry.add('foo-dup', { bar: true });

        assert.throws(() => Registry.add('foo-dup', { bar: false }), /already an extension/);
    });
});
