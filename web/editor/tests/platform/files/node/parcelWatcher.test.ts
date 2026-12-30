/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { RunOnceWorker } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { isWindows } from '@vswork/core/common/platform.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IFileChange } from '@vswork/platform/files/common/files.js';
import { IRecursiveWatchRequest } from '@vswork/platform/files/common/watcher.js';
import { ParcelWatcher, ParcelWatcherInstance } from '@vswork/platform/files/node/watcher/parcel/parcelWatcher.js';

class TestParcelWatcher extends ParcelWatcher {
    async deduplicateRequests(requests: IRecursiveWatchRequest[]): Promise<IRecursiveWatchRequest[]> {
        return this.removeDuplicateRequests(requests, false /* validate paths skipped for tests */);
    }

    testAddPredefinedExcludes(initialExcludes: string[]): string[] {
        return this.addPredefinedExcludes(initialExcludes);
    }
}

suite('File Watcher (parcel) request deduplication', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('uncorrelated same-root requests preserve a broad watcher in either order', async () => {
        const watcher = store.add(new TestParcelWatcher());
        const broad: IRecursiveWatchRequest = { path: '/workspace', excludes: [], recursive: true };
        const narrow: IRecursiveWatchRequest = {
            path: '/workspace',
            excludes: [],
            includes: ['mcp/*.mjs'],
            recursive: true
        };

        assert.deepStrictEqual(await watcher.deduplicateRequests([broad, narrow]), [broad]);
        assert.deepStrictEqual(await watcher.deduplicateRequests([narrow, broad]), [broad]);
    });

    test('uncorrelated same-root requests combine narrow includes and preserve shared excludes', async () => {
        const watcher = store.add(new TestParcelWatcher());
        const first: IRecursiveWatchRequest = {
            path: '/workspace',
            excludes: ['**/node_modules/**'],
            includes: ['mcp/*.mjs'],
            recursive: true
        };
        const second: IRecursiveWatchRequest = {
            path: '/workspace',
            excludes: ['**/node_modules/**'],
            includes: ['.custom/agents/*.md'],
            recursive: true
        };

        assert.deepStrictEqual(await watcher.deduplicateRequests([first, second]), [
            { ...first, includes: ['mcp/*.mjs', '.custom/agents/*.md'] }
        ]);
    });

    test('uncorrelated same-root requests combine overlapping narrow includes', async () => {
        const watcher = store.add(new TestParcelWatcher());
        const first: IRecursiveWatchRequest = {
            path: '/workspace',
            excludes: [],
            includes: ['mcp/*.mjs', 'shared/**'],
            recursive: true
        };
        const second: IRecursiveWatchRequest = {
            path: '/workspace',
            excludes: [],
            includes: ['shared/*.json', '.custom/agents/*.md'],
            recursive: true
        };

        assert.deepStrictEqual(await watcher.deduplicateRequests([first, second]), [
            { ...first, includes: ['mcp/*.mjs', 'shared/**', 'shared/*.json', '.custom/agents/*.md'] }
        ]);
    });

    test('uncorrelated same-root requests retain overlapping excludes', async () => {
        const watcher = store.add(new TestParcelWatcher());
        const first: IRecursiveWatchRequest = {
            path: '/workspace',
            excludes: ['**/node_modules/**', '**/dist/**'],
            recursive: true
        };
        const second: IRecursiveWatchRequest = {
            path: '/workspace',
            excludes: ['**/node_modules/**'],
            recursive: true
        };

        assert.deepStrictEqual(await watcher.deduplicateRequests([first, second]), [
            { ...first, excludes: ['**/node_modules/**'] }
        ]);
    });

    test('uncorrelated same-root requests do not retain exclusions absent from another request', async () => {
        const watcher = store.add(new TestParcelWatcher());
        const first: IRecursiveWatchRequest = { path: '/workspace', excludes: ['mcp/**'], recursive: true };
        const second: IRecursiveWatchRequest = {
            path: '/workspace',
            excludes: [],
            includes: ['mcp/*.mjs'],
            recursive: true
        };

        assert.deepStrictEqual(await watcher.deduplicateRequests([first, second]), [{ ...first, excludes: [] }]);
    });

    test('requests with different correlation IDs remain separate', async () => {
        const watcher = store.add(new TestParcelWatcher());
        const first: IRecursiveWatchRequest = { path: '/workspace', excludes: [], recursive: true, correlationId: 1 };
        const second: IRecursiveWatchRequest = {
            path: '/workspace',
            excludes: [],
            includes: ['mcp/*.mjs'],
            recursive: true,
            correlationId: 2
        };

        assert.deepStrictEqual(await watcher.deduplicateRequests([first, second]), [first, second]);
    });

    (!isWindows ? test.skip : test)(
        'normalizes Windows backslash excludes while preserving glob escapes and literal bracket paths',
        () => {
            const watcher = store.add(new TestParcelWatcher());
            const excludes = watcher.testAddPredefinedExcludes([
                'C:\\Users\\01056445\\.vscode-server\\extensions/**',
                '\\\\server\\share\\01\\**',
                'foo\\**\\*.js',
                'C:\\Users\\[archive]\\dist',
                '**/\\[generated\\]/**',
                '.git/objects/**'
            ]);

            assert.deepStrictEqual(excludes, [
                'C:/Users/01056445/.vscode-server/extensions/**',
                '//server/share/01/**',
                'foo/**/*.js',
                'C:/Users\\[archive]/dist',
                '**/\\[generated\\]/**',
                '.git/objects/**'
            ]);
        }
    );

    (!isWindows ? test.skip : test)(
        'uncorrelated same-root requests retain equivalent excludes across slash styles',
        async () => {
            const watcher = store.add(new TestParcelWatcher());
            const first: IRecursiveWatchRequest = {
                path: 'C:\\workspace',
                excludes: ['foo\\**\\*.js'],
                recursive: true
            };
            const second: IRecursiveWatchRequest = {
                path: 'C:\\workspace',
                excludes: ['foo/**/*.js'],
                recursive: true
            };

            assert.deepStrictEqual(await watcher.deduplicateRequests([first, second]), [
                { ...first, excludes: ['foo\\**\\*.js'] }
            ]);
        }
    );

    (!isWindows ? test.skip : test)(
        'ParcelWatcherInstance.exclude matches normalized backslash globs and literal directory descendants',
        () => {
            const worker = store.add(new RunOnceWorker<IFileChange>(() => {}, 0));
            const instance = store.add(
                new ParcelWatcherInstance(
                    Promise.resolve(),
                    {
                        path: 'C:\\Users\\01056445',
                        excludes: ['foo\\**\\*.js', 'C:\\Users\\01056445\\.vscode-server\\extensions'],
                        recursive: true
                    },
                    0,
                    CancellationToken.None,
                    worker,
                    async () => {}
                )
            );

            assert.strictEqual(instance.exclude('C:\\Users\\01056445\\foo\\test.js'), true);
            assert.strictEqual(instance.exclude('C:\\Users\\01056445\\foo\\test.ts'), false);
            assert.strictEqual(instance.exclude('C:\\Users\\01056445\\.vscode-server\\extensions\\ext\\file.js'), true);
            assert.strictEqual(instance.exclude('C:\\Users\\01056445\\.vscode-server\\other\\file.js'), false);
        }
    );
});
