/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@/vs/base/common/async.js';
import { posix, win32 } from '@/vs/base/common/path.js';
import { URI } from '@/vs/base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/tests/editor/core/common/utils.js';

import { AbstractPathService } from '@/vs/workbench/services/path/common/pathService.js';
import { TestEnvironmentService } from '@web/tests/editor/workbench/browser/workbenchTestServices.js';
import { TestContextService } from '@web/tests/editor/workbench/common/workbenchTestServices.js';

suite('PathService', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    function createPathService(): AbstractPathService {
        return new (class extends AbstractPathService {
            constructor() {
                super(URI.file('/home/test'), TestEnvironmentService, new TestContextService());
            }
        })();
    }

    test('resolves mixed registered authorities and falls back when semantics are unknown', async () => {
        const pathService = createPathService();
        const first = disposables.add(
            pathService.registerPathProvider('test-remote', {
                getPath: (resource) => asPromise(() => (resource.authority === 'windows' ? win32 : undefined))
            })
        );
        const second = pathService.registerPathProvider('test-remote', {
            getPath: (resource) => asPromise(() => (resource.authority === 'linux' ? posix : undefined))
        });
        const windows = URI.from({ scheme: 'test-remote', authority: 'windows', path: '/' });
        const linux = URI.from({ scheme: 'test-remote', authority: 'linux', path: '/' });
        const unknown = URI.from({ scheme: 'test-remote', authority: 'unknown', path: '/' });

        assert.deepStrictEqual(
            {
                windows: {
                    operatingSystem: await pathService.getOperatingSystem(windows),
                    separator: (await pathService.getPath(windows))?.sep
                },
                linux: {
                    operatingSystem: await pathService.getOperatingSystem(linux),
                    separator: (await pathService.getPath(linux))?.sep
                },
                unknown: await pathService.getPath(unknown)
            },
            {
                windows: { operatingSystem: undefined, separator: '\\' },
                linux: { operatingSystem: undefined, separator: '/' },
                unknown: undefined
            }
        );

        second.dispose();
        first.dispose();
    });
});
