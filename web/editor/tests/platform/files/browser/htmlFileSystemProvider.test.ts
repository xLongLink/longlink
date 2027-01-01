/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@/vs/base/common/async.js';
import { joinPath } from '@/vs/base/common/resources.js';
import { upcastPartial } from '@web/editor/tests/core/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/editor/tests/core/common/utils.js';

import { HTMLFileSystemProvider } from '@/vs/platform/files/browser/htmlFileSystemProvider.js';
import { NullLogService } from '@/vs/platform/log/common/log.js';

suite('HTMLFileSystemProvider', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    test('resolves registered and nested directory handles', async () => {
        const nestedHandle = upcastPartial<FileSystemDirectoryHandle>({ kind: 'directory', name: 'nested' });
        const rootHandle = upcastPartial<FileSystemDirectoryHandle>({
            kind: 'directory',
            name: 'root',
            getDirectoryHandle: (name) =>
                asPromise(() => {
                    if (name === nestedHandle.name) {
                        return nestedHandle;
                    }
                    throw new DOMException('Not found', 'NotFoundError');
                })
        });
        const provider = disposables.add(new HTMLFileSystemProvider(undefined, 'test', new NullLogService()));
        const rootResource = await provider.registerDirectoryHandle(rootHandle);

        assert.deepStrictEqual(
            {
                root: (await provider.getDirectoryHandle(rootResource)) === rootHandle,
                nested: (await provider.getDirectoryHandle(joinPath(rootResource, nestedHandle.name))) === nestedHandle
            },
            { root: true, nested: true }
        );
    });
});
