/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { VSBuffer } from '@/vs/base/common/buffer.js';
import { joinPath } from '@/vs/base/common/resources.js';
import { URI } from '@/vs/base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/tests/editor/core/common/utils.js';
import { IEnvironmentService } from '@/vs/platform/environment/common/environment.js';
import {
    ExtensionStorageService,
    IExtensionStorageService
} from '@/vs/platform/extensionManagement/common/extensionStorage.js';
import { IFileService } from '@/vs/platform/files/common/files.js';
import { NullLogService } from '@/vs/platform/log/common/log.js';
import { IStorageService, StorageScope } from '@/vs/platform/storage/common/storage.js';
import { createInMemoryFileService } from '@web/tests/editor/platform/files/common/inMemoryFileService.js';
import { TestInstantiationService } from '@web/tests/editor/platform/instantiation/common/instantiationServiceMock.js';
import { TestWorkspace } from '@web/tests/editor/platform/workspace/common/testWorkspace.js';
import { UriIdentityService } from '@/vs/platform/uriIdentity/common/uriIdentityService.js';
import {
    IUserDataProfilesService,
    UserDataProfilesService
} from '@/vs/platform/userDataProfile/common/userDataProfile.js';

import { migrateExtensionStorage } from '@/vs/workbench/services/extensions/common/extensionStorageMigration.js';
import { IUserDataProfileService } from '@/vs/workbench/services/userDataProfile/common/userDataProfile.js';
import { UserDataProfileService } from '@/vs/workbench/services/userDataProfile/common/userDataProfileService.js';
import { workbenchInstantiationService } from '@web/tests/editor/workbench/browser/workbenchTestServices.js';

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
