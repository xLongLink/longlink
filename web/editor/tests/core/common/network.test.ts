/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { FileAccess, nodeModulesPath, Schemas } from '../../../../src/vs/base/common/network.js';
import { isWeb } from '../../../../src/vs/base/common/platform.js';
import { isEqual } from '../../../../src/vs/base/common/resources.js';
import { URI } from '../../../../src/vs/base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from './utils.js';

suite('network', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('FileAccess resolves dependencies from the application root in development and packaged builds', () => {
        const previousRoot = globalThis._VSCODE_FILE_ROOT;
        try {
            for (const output of ['.build/out/', 'out/']) {
                globalThis._VSCODE_FILE_ROOT = `https://example.com/static/${output}`;
                assert.strictEqual(FileAccess.asBrowserUri('vs/main.js').path, `/static/${output}vs/main.js`);
                assert.strictEqual(FileAccess.asBrowserUri(`${nodeModulesPath}/lib`).path, '/static/node_modules/lib');
            }
        } finally {
            globalThis._VSCODE_FILE_ROOT = previousRoot;
        }
    });

    (isWeb ? test.skip : test)('FileAccess: URI (native)', () => {
        // asCodeUri() & asFileUri(): simple, without authority
        let originalFileUri = URI.file('network.test.ts');
        let browserUri = FileAccess.uriToBrowserUri(originalFileUri);
        assert.ok(browserUri.authority.length > 0);
        let fileUri = FileAccess.uriToFileUri(browserUri);
        assert.strictEqual(fileUri.authority.length, 0);
        assert(isEqual(originalFileUri, fileUri));

        // asCodeUri() & asFileUri(): with authority
        originalFileUri = URI.file('network.test.ts').with({ authority: 'test-authority' });
        browserUri = FileAccess.uriToBrowserUri(originalFileUri);
        assert.strictEqual(browserUri.authority, originalFileUri.authority);
        fileUri = FileAccess.uriToFileUri(browserUri);
        assert(isEqual(originalFileUri, fileUri));
    });

    (isWeb ? test.skip : test)('FileAccess: moduleId (native)', () => {
        const browserUri = FileAccess.asBrowserUri('vs/base/test/node/network.test');
        assert.strictEqual(browserUri.scheme, Schemas.vscodeFileResource);

        const fileUri = FileAccess.asFileUri('vs/base/test/node/network.test');
        assert.strictEqual(fileUri.scheme, Schemas.file);
    });

    (isWeb ? test.skip : test)('FileAccess: query and fragment is dropped (native)', () => {
        const originalFileUri = URI.file('network.test.ts').with({ query: 'foo=bar', fragment: 'something' });
        const browserUri = FileAccess.uriToBrowserUri(originalFileUri);
        assert.strictEqual(browserUri.query, '');
        assert.strictEqual(browserUri.fragment, '');
    });

    (isWeb ? test.skip : test)(
        'FileAccess: query and fragment is kept if URI is already of same scheme (native)',
        () => {
            const originalFileUri = URI.file('network.test.ts').with({ query: 'foo=bar', fragment: 'something' });
            const browserUri = FileAccess.uriToBrowserUri(originalFileUri.with({ scheme: Schemas.vscodeFileResource }));
            assert.strictEqual(browserUri.query, 'foo=bar');
            assert.strictEqual(browserUri.fragment, 'something');

            const fileUri = FileAccess.uriToFileUri(originalFileUri);
            assert.strictEqual(fileUri.query, 'foo=bar');
            assert.strictEqual(fileUri.fragment, 'something');
        }
    );

    (isWeb ? test.skip : test)('FileAccess: web', () => {
        const originalHttpsUri = URI.file('network.test.ts').with({ scheme: 'https' });
        const browserUri = FileAccess.uriToBrowserUri(originalHttpsUri);
        assert.strictEqual(originalHttpsUri.toString(), browserUri.toString());
    });

    test('FileAccess: remote URIs', () => {
        const originalRemoteUri = URI.file('network.test.ts').with({ scheme: Schemas.vscodeRemote });
        const browserUri = FileAccess.uriToBrowserUri(originalRemoteUri);
        assert.notStrictEqual(originalRemoteUri.scheme, browserUri.scheme);
    });
});
