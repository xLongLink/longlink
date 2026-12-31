/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { VSBuffer } from '@vswork/core/common/buffer.js';
import { joinPath } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import {
    ExtensionStorageService,
    IExtensionStorageService
} from '@vswork/platform/extensionManagement/common/extensionStorage.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { IStorageService, StorageScope } from '@vswork/platform/storage/common/storage.js';
import { createInMemoryFileService } from '@vswork/platform/tests/files/common/inMemoryFileService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { TestWorkspace } from '@vswork/platform/tests/workspace/common/testWorkspace.js';
import { UriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentityService.js';
import {
    IUserDataProfilesService,
    UserDataProfilesService
} from '@vswork/platform/userDataProfile/common/userDataProfile.js';

import { migrateExtensionStorage } from '../../../../../../src/vs/workbench/services/extensions/common/extensionStorageMigration.js';
import { IUserDataProfileService } from '../../../../../../src/vs/workbench/services/userDataProfile/common/userDataProfile.js';
import { UserDataProfileService } from '../../../../../../src/vs/workbench/services/userDataProfile/common/userDataProfileService.js';
import { workbenchInstantiationService } from '../../../browser/workbenchTestServices.js';

suite('ExtensionStorageMigration', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();
    const ROOT = URI.file('tests').with({ scheme: 'vscode-tests' });
    const workspaceStorageHome = joinPath(ROOT, 'workspaceStorageHome');

    let instantiationService: TestInstantiationService;

    setup(() => {
        instantiationService = workbenchInstantiationService(undefined, disposables);

        const fileService = createInMemoryFileService(disposables, ROOT.scheme);
        instantiationService.stub(IFileService, fileService);
        const environmentService = instantiationService.stub(IEnvironmentService, {
            userRoamingDataHome: ROOT,
            workspaceStorageHome,
            cacheHome: ROOT
        });
        const userDataProfilesService = instantiationService.stub(
            IUserDataProfilesService,
            disposables.add(
                new UserDataProfilesService(
                    environmentService,
                    fileService,
                    disposables.add(new UriIdentityService(fileService)),
                    new NullLogService()
                )
            )
        );
        instantiationService.stub(
            IUserDataProfileService,
            disposables.add(new UserDataProfileService(userDataProfilesService.defaultProfile))
        );

        instantiationService.stub(
            IExtensionStorageService,
            disposables.add(instantiationService.createInstance(ExtensionStorageService))
        );
    });

    test('migrate extension storage', async () => {
        const fromExtensionId = 'pub.from';
        const toExtensionId = 'pub.to';
        const storageMigratedKey = `extensionStorage.migrate.${fromExtensionId}-${toExtensionId}`;
        const extensionStorageService = instantiationService.get(IExtensionStorageService);
        const fileService = instantiationService.get(IFileService);
        const storageService = instantiationService.get(IStorageService);
        const userDataProfilesService = instantiationService.get(IUserDataProfilesService);

        extensionStorageService.setExtensionState(fromExtensionId, { globalKey: 'hello global state' }, true);
        extensionStorageService.setExtensionState(fromExtensionId, { workspaceKey: 'hello workspace state' }, false);
        await fileService.writeFile(
            joinPath(userDataProfilesService.defaultProfile.globalStorageHome, fromExtensionId),
            VSBuffer.fromString('hello global storage')
        );
        await fileService.writeFile(
            joinPath(workspaceStorageHome, TestWorkspace.id, fromExtensionId),
            VSBuffer.fromString('hello workspace storage')
        );

        await migrateExtensionStorage(fromExtensionId, toExtensionId, true, instantiationService);
        await migrateExtensionStorage(fromExtensionId, toExtensionId, false, instantiationService);

        assert.deepStrictEqual(extensionStorageService.getExtensionState(fromExtensionId, true), undefined);
        assert.deepStrictEqual(extensionStorageService.getExtensionState(fromExtensionId, false), undefined);
        assert.deepStrictEqual(
            await fileService.exists(
                joinPath(userDataProfilesService.defaultProfile.globalStorageHome, fromExtensionId)
            ),
            false
        );
        assert.deepStrictEqual(
            await fileService.exists(joinPath(workspaceStorageHome, TestWorkspace.id, fromExtensionId)),
            false
        );

        assert.deepStrictEqual(extensionStorageService.getExtensionState(toExtensionId, true), {
            globalKey: 'hello global state'
        });
        assert.deepStrictEqual(extensionStorageService.getExtensionState(toExtensionId, false), {
            workspaceKey: 'hello workspace state'
        });
        assert.deepStrictEqual(
            (
                await fileService.readFile(
                    joinPath(userDataProfilesService.defaultProfile.globalStorageHome, toExtensionId)
                )
            ).value.toString(),
            'hello global storage'
        );
        assert.deepStrictEqual(
            (
                await fileService.readFile(joinPath(workspaceStorageHome, TestWorkspace.id, toExtensionId))
            ).value.toString(),
            'hello workspace storage'
        );

        assert.deepStrictEqual(storageService.get(storageMigratedKey, StorageScope.PROFILE), 'true');
        assert.deepStrictEqual(storageService.get(storageMigratedKey, StorageScope.WORKSPACE), 'true');
    });

    test('migrate extension storage when does not exist', async () => {
        const fromExtensionId = 'pub.from';
        const toExtensionId = 'pub.to';
        const storageMigratedKey = `extensionStorage.migrate.${fromExtensionId}-${toExtensionId}`;
        const extensionStorageService = instantiationService.get(IExtensionStorageService);
        const fileService = instantiationService.get(IFileService);
        const storageService = instantiationService.get(IStorageService);
        const userDataProfilesService = instantiationService.get(IUserDataProfilesService);

        await migrateExtensionStorage(fromExtensionId, toExtensionId, true, instantiationService);
        await migrateExtensionStorage(fromExtensionId, toExtensionId, false, instantiationService);

        assert.deepStrictEqual(extensionStorageService.getExtensionState(fromExtensionId, true), undefined);
        assert.deepStrictEqual(extensionStorageService.getExtensionState(fromExtensionId, false), undefined);
        assert.deepStrictEqual(
            await fileService.exists(
                joinPath(userDataProfilesService.defaultProfile.globalStorageHome, fromExtensionId)
            ),
            false
        );
        assert.deepStrictEqual(
            await fileService.exists(joinPath(workspaceStorageHome, TestWorkspace.id, fromExtensionId)),
            false
        );

        assert.deepStrictEqual(extensionStorageService.getExtensionState(toExtensionId, true), undefined);
        assert.deepStrictEqual(extensionStorageService.getExtensionState(toExtensionId, false), undefined);
        assert.deepStrictEqual(
            await fileService.exists(joinPath(userDataProfilesService.defaultProfile.globalStorageHome, toExtensionId)),
            false
        );
        assert.deepStrictEqual(
            await fileService.exists(joinPath(workspaceStorageHome, TestWorkspace.id, toExtensionId)),
            false
        );

        assert.deepStrictEqual(storageService.get(storageMigratedKey, StorageScope.PROFILE), 'true');
        assert.deepStrictEqual(storageService.get(storageMigratedKey, StorageScope.WORKSPACE), 'true');
    });
});
