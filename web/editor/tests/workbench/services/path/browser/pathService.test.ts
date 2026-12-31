/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { Schemas } from '@vswork/core/common/network.js';
import { posix, win32 } from '@vswork/core/common/path.js';
import { OperatingSystem } from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import type { IRemoteAgentEnvironment } from '@vswork/platform/remote/common/remoteAgentEnvironment.js';

import { AbstractPathService } from '../../../../../../src/vs/workbench/services/path/common/pathService.js';
import type { IRemoteAgentService } from '../../../../../../src/vs/workbench/services/remote/common/remoteAgentService.js';
import { TestEnvironmentService } from '../../../browser/workbenchTestServices.js';
import { TestContextService } from '../../../common/workbenchTestServices.js';

suite('PathService', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    function createPathService(remoteOperatingSystem: OperatingSystem | undefined): AbstractPathService {
        const remoteAgentService = upcastPartial<IRemoteAgentService>({
            getEnvironment: () =>
                asPromise(() =>
                    remoteOperatingSystem === undefined
                        ? null
                        : upcastPartial<IRemoteAgentEnvironment>({ os: remoteOperatingSystem })
                )
        });
        return new (class extends AbstractPathService {
            constructor() {
                super(URI.file('/home/test'), remoteAgentService, TestEnvironmentService, new TestContextService());
            }
        })();
    }

    test('resolves ambient vscode-remote semantics from the remote environment', async () => {
        const pathService = createPathService(OperatingSystem.Windows);
        const resource = URI.from({ scheme: Schemas.vscodeRemote, authority: 'ssh-remote+host', path: '/workspace' });

        assert.deepStrictEqual(
            {
                operatingSystem: await pathService.getOperatingSystem(resource),
                separator: (await pathService.getPath(resource))?.sep
            },
            { operatingSystem: OperatingSystem.Windows, separator: '\\' }
        );
    });

    test('resolves mixed registered authorities and falls back when semantics are unknown', async () => {
        const pathService = createPathService(undefined);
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
