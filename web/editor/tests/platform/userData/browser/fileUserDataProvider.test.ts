/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { VSBuffer } from '@vswork/core/common/buffer.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable, IDisposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { dirname, isEqual, joinPath } from '@vswork/core/common/resources.js';
import { ReadableStreamEvents } from '@vswork/core/common/stream.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { IEnvironmentService } from '../../../../../src/vs/platform/environment/common/environment.js';
import { AbstractNativeEnvironmentService } from '../../../../../src/vs/platform/environment/common/environmentService.js';
import {
    FileChangeType,
    FileSystemProviderCapabilities,
    FileType,
    IFileChange,
    IFileOpenOptions,
    IFileReadStreamOptions,
    IFileService,
    IFileSystemProviderWithFileReadStreamCapability,
    IFileSystemProviderWithFileReadWriteCapability,
    IFileSystemProviderWithOpenReadWriteCloseCapability,
    IStat
} from '../../../../../src/vs/platform/files/common/files.js';
import { FileService } from '../../../../../src/vs/platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '../../../../../src/vs/platform/files/common/inMemoryFilesystemProvider.js';
import { NullLogService } from '../../../../../src/vs/platform/log/common/log.js';
import product from '../../../../../src/vs/platform/product/common/product.js';
import { UriIdentityService } from '../../../../../src/vs/platform/uriIdentity/common/uriIdentityService.js';
import { FileUserDataProvider } from '../../../../../src/vs/platform/userData/common/fileUserDataProvider.js';
import {
    IUserDataProfilesService,
    UserDataProfilesService
} from '../../../../../src/vs/platform/userDataProfile/common/userDataProfile.js';

const ROOT = URI.file('tests').with({ scheme: 'vscode-tests' });

class TestEnvironmentService extends AbstractNativeEnvironmentService {
    constructor(private readonly _appSettingsHome: URI) {
        super(
            { _: [] },
            { homeDir: _appSettingsHome.fsPath, tmpDir: _appSettingsHome.fsPath, userDataDir: _appSettingsHome.fsPath },
            { _serviceBrand: undefined, ...product }
        );
    }
    override get userRoamingDataHome() {
        return this._appSettingsHome.with({ scheme: Schemas.vscodeUserData });
    }
    override get cacheHome() {
        return this.userRoamingDataHome;
    }
}

suite('FileUserDataProvider', () => {
    let testObject: IFileService;
    let userDataHomeOnDisk: URI;
    let backupWorkspaceHomeOnDisk: URI;
    let environmentService: IEnvironmentService;
    let userDataProfilesService: IUserDataProfilesService;
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();
    let fileUserDataProvider: FileUserDataProvider;

    setup(async () => {
        const logService = new NullLogService();
        testObject = disposables.add(new FileService(logService));
        const fileSystemProvider = disposables.add(new InMemoryFileSystemProvider());
        disposables.add(testObject.registerProvider(ROOT.scheme, fileSystemProvider));

        userDataHomeOnDisk = joinPath(ROOT, 'User');
        const backupHome = joinPath(ROOT, 'Backups');
        backupWorkspaceHomeOnDisk = joinPath(backupHome, 'workspaceId');
        await testObject.createFolder(userDataHomeOnDisk);
        await testObject.createFolder(backupWorkspaceHomeOnDisk);

        environmentService = new TestEnvironmentService(userDataHomeOnDisk);
        const uriIdentityService = disposables.add(new UriIdentityService(testObject));
        userDataProfilesService = disposables.add(
            new UserDataProfilesService(environmentService, testObject, uriIdentityService, logService)
        );

        fileUserDataProvider = disposables.add(
            new FileUserDataProvider(
                ROOT.scheme,
                fileSystemProvider,
                Schemas.vscodeUserData,
                userDataProfilesService,
                uriIdentityService,
                logService
            )
        );
        disposables.add(fileUserDataProvider);
        disposables.add(testObject.registerProvider(Schemas.vscodeUserData, fileUserDataProvider));
    });

    test('exists return false when file does not exist', async () => {
        const exists = await testObject.exists(userDataProfilesService.defaultProfile.settingsResource);
        assert.strictEqual(exists, false);
    });

    test('does not advertise or emulate atomic rename for unsupported backing providers', async () => {
        assert.strictEqual(fileUserDataProvider.capabilities & FileSystemProviderCapabilities.FileAtomicRename, 0);
        await assert.rejects(
            async () =>
                fileUserDataProvider.renameFileAtomic(
                    joinPath(environmentService.userRoamingDataHome, 'source'),
                    joinPath(environmentService.userRoamingDataHome, 'target'),
                    { overwrite: true }
                ),
            /Atomic rename not supported/
        );
    });

    test('forwards atomic rename with translated user-data URIs', async () => {
        const nativeScheme = 'atomic-native-test';
        const userScheme = 'atomic-user-data-test';
        const nativeProvider = disposables.add(
            new (class extends InMemoryFileSystemProvider {
                renamed: string[] = [];
                override get capabilities(): FileSystemProviderCapabilities {
                    return super.capabilities | FileSystemProviderCapabilities.FileAtomicRename;
                }
                async renameFileAtomic(from: URI, to: URI, options: { overwrite: boolean }): Promise<void> {
                    this.renamed = [from.scheme, to.scheme];
                    return super.rename(from, to, options);
                }
            })()
        );
        disposables.add(testObject.registerProvider(nativeScheme, nativeProvider));
        const identityService = disposables.add(new UriIdentityService(testObject));
        const wrapper = disposables.add(
            new FileUserDataProvider(
                nativeScheme,
                nativeProvider,
                userScheme,
                userDataProfilesService,
                identityService,
                new NullLogService()
            )
        );
        disposables.add(testObject.registerProvider(userScheme, wrapper));
        const source = joinPath(ROOT.with({ scheme: userScheme }), 'source');
        const target = joinPath(ROOT.with({ scheme: userScheme }), 'target');
        await testObject.writeFile(source, VSBuffer.fromString('new'));
        await testObject.writeFile(target, VSBuffer.fromString('old'));
        await testObject.move(source, target, true, { atomic: true });
        assert.deepStrictEqual(
            {
                renamed: nativeProvider.renamed,
                content: (await testObject.readFile(target)).value.toString(),
                sourceExists: await testObject.exists(source)
            },
            { renamed: [nativeScheme, nativeScheme], content: 'new', sourceExists: false }
        );
    });

    test('read file throws error if not exist', async () => {
        await assert.rejects(testObject.readFile(userDataProfilesService.defaultProfile.settingsResource));
    });

    test('read existing file', async () => {
        await testObject.writeFile(joinPath(userDataHomeOnDisk, 'settings.json'), VSBuffer.fromString('{}'));
        const result = await testObject.readFile(userDataProfilesService.defaultProfile.settingsResource);
        assert.strictEqual(result.value.toString(), '{}');
    });

    test('create file', async () => {
        const resource = userDataProfilesService.defaultProfile.settingsResource;
        const actual1 = await testObject.createFile(resource, VSBuffer.fromString('{}'));
        assert.strictEqual(actual1.resource.toString(), resource.toString());
        const actual2 = await testObject.readFile(joinPath(userDataHomeOnDisk, 'settings.json'));
        assert.strictEqual(actual2.value.toString(), '{}');
    });

    test('write file creates the file if not exist', async () => {
        const resource = userDataProfilesService.defaultProfile.settingsResource;
        const actual1 = await testObject.writeFile(resource, VSBuffer.fromString('{}'));
        assert.strictEqual(actual1.resource.toString(), resource.toString());
        const actual2 = await testObject.readFile(joinPath(userDataHomeOnDisk, 'settings.json'));
        assert.strictEqual(actual2.value.toString(), '{}');
    });

    test('write to existing file', async () => {
        const resource = userDataProfilesService.defaultProfile.settingsResource;
        await testObject.writeFile(joinPath(userDataHomeOnDisk, 'settings.json'), VSBuffer.fromString('{}'));
        const actual1 = await testObject.writeFile(resource, VSBuffer.fromString('{a:1}'));
        assert.strictEqual(actual1.resource.toString(), resource.toString());
        const actual2 = await testObject.readFile(joinPath(userDataHomeOnDisk, 'settings.json'));
        assert.strictEqual(actual2.value.toString(), '{a:1}');
    });

    test('delete file', async () => {
        await testObject.writeFile(joinPath(userDataHomeOnDisk, 'settings.json'), VSBuffer.fromString(''));
        await testObject.del(userDataProfilesService.defaultProfile.settingsResource);
        const result = await testObject.exists(joinPath(userDataHomeOnDisk, 'settings.json'));
        assert.strictEqual(false, result);
    });

    test('resolve file', async () => {
        await testObject.writeFile(joinPath(userDataHomeOnDisk, 'settings.json'), VSBuffer.fromString(''));
        const result = await testObject.resolve(userDataProfilesService.defaultProfile.settingsResource);
        assert.ok(!result.isDirectory);
        assert.ok(result.children === undefined);
    });

    test('exists return false for folder that does not exist', async () => {
        const exists = await testObject.exists(userDataProfilesService.defaultProfile.promptsHome);
        assert.strictEqual(exists, false);
    });

    test('exists return true for folder that exists', async () => {
        await testObject.createFolder(joinPath(userDataHomeOnDisk, 'prompts'));
        const exists = await testObject.exists(userDataProfilesService.defaultProfile.promptsHome);
        assert.strictEqual(exists, true);
    });

    test('read file throws error for folder', async () => {
        await testObject.createFolder(joinPath(userDataHomeOnDisk, 'prompts'));
        await assert.rejects(testObject.readFile(userDataProfilesService.defaultProfile.promptsHome));
    });

    test('read file under folder', async () => {
        await testObject.createFolder(joinPath(userDataHomeOnDisk, 'prompts'));
        await testObject.writeFile(joinPath(userDataHomeOnDisk, 'prompts', 'settings.json'), VSBuffer.fromString('{}'));
        const resource = joinPath(userDataProfilesService.defaultProfile.promptsHome, 'settings.json');
        const actual = await testObject.readFile(resource);
        assert.strictEqual(actual.resource.toString(), resource.toString());
        assert.strictEqual(actual.value.toString(), '{}');
    });

    test('read file under sub folder', async () => {
        await testObject.createFolder(joinPath(userDataHomeOnDisk, 'prompts', 'java'));
        await testObject.writeFile(
            joinPath(userDataHomeOnDisk, 'prompts', 'java', 'settings.json'),
            VSBuffer.fromString('{}')
        );
        const resource = joinPath(userDataProfilesService.defaultProfile.promptsHome, 'java/settings.json');
        const actual = await testObject.readFile(resource);
        assert.strictEqual(actual.resource.toString(), resource.toString());
        assert.strictEqual(actual.value.toString(), '{}');
    });

    test('create file under folder that exists', async () => {
        await testObject.createFolder(joinPath(userDataHomeOnDisk, 'prompts'));
        const resource = joinPath(userDataProfilesService.defaultProfile.promptsHome, 'settings.json');
        const actual1 = await testObject.createFile(resource, VSBuffer.fromString('{}'));
        assert.strictEqual(actual1.resource.toString(), resource.toString());
        const actual2 = await testObject.readFile(joinPath(userDataHomeOnDisk, 'prompts', 'settings.json'));
        assert.strictEqual(actual2.value.toString(), '{}');
    });

    test('create file under folder that does not exist', async () => {
        const resource = joinPath(userDataProfilesService.defaultProfile.promptsHome, 'settings.json');
        const actual1 = await testObject.createFile(resource, VSBuffer.fromString('{}'));
        assert.strictEqual(actual1.resource.toString(), resource.toString());
        const actual2 = await testObject.readFile(joinPath(userDataHomeOnDisk, 'prompts', 'settings.json'));
        assert.strictEqual(actual2.value.toString(), '{}');
    });

    test('write to not existing file under container that exists', async () => {
        await testObject.createFolder(joinPath(userDataHomeOnDisk, 'prompts'));
        const resource = joinPath(userDataProfilesService.defaultProfile.promptsHome, 'settings.json');
        const actual1 = await testObject.writeFile(resource, VSBuffer.fromString('{}'));
        assert.strictEqual(actual1.resource.toString(), resource.toString());
        const actual = await testObject.readFile(joinPath(userDataHomeOnDisk, 'prompts', 'settings.json'));
        assert.strictEqual(actual.value.toString(), '{}');
    });

    test('write to not existing file under container that does not exists', async () => {
        const resource = joinPath(userDataProfilesService.defaultProfile.promptsHome, 'settings.json');
        const actual1 = await testObject.writeFile(resource, VSBuffer.fromString('{}'));
        assert.strictEqual(actual1.resource.toString(), resource.toString());
        const actual = await testObject.readFile(joinPath(userDataHomeOnDisk, 'prompts', 'settings.json'));
        assert.strictEqual(actual.value.toString(), '{}');
    });

    test('write to existing file under container', async () => {
        await testObject.createFolder(joinPath(userDataHomeOnDisk, 'prompts'));
        await testObject.writeFile(joinPath(userDataHomeOnDisk, 'prompts', 'settings.json'), VSBuffer.fromString('{}'));
        const resource = joinPath(userDataProfilesService.defaultProfile.promptsHome, 'settings.json');
        const actual1 = await testObject.writeFile(resource, VSBuffer.fromString('{a:1}'));
        assert.strictEqual(actual1.resource.toString(), resource.toString());
        const actual = await testObject.readFile(joinPath(userDataHomeOnDisk, 'prompts', 'settings.json'));
        assert.strictEqual(actual.value.toString(), '{a:1}');
    });

    test('write file under sub container', async () => {
        const resource = joinPath(userDataProfilesService.defaultProfile.promptsHome, 'java/settings.json');
        const actual1 = await testObject.writeFile(resource, VSBuffer.fromString('{}'));
        assert.strictEqual(actual1.resource.toString(), resource.toString());
        const actual = await testObject.readFile(joinPath(userDataHomeOnDisk, 'prompts', 'java', 'settings.json'));
        assert.strictEqual(actual.value.toString(), '{}');
    });

    test('delete throws error for folder that does not exist', async () => {
        await assert.rejects(testObject.del(userDataProfilesService.defaultProfile.promptsHome));
    });

    test('delete not existing file under container that exists', async () => {
        await testObject.createFolder(joinPath(userDataHomeOnDisk, 'prompts'));
        await assert.rejects(
            testObject.del(joinPath(userDataProfilesService.defaultProfile.promptsHome, 'settings.json'))
        );
    });

    test('delete not existing file under container that does not exists', async () => {
        await assert.rejects(
            testObject.del(joinPath(userDataProfilesService.defaultProfile.promptsHome, 'settings.json'))
        );
    });

    test('delete existing file under folder', async () => {
        await testObject.createFolder(joinPath(userDataHomeOnDisk, 'prompts'));
        await testObject.writeFile(joinPath(userDataHomeOnDisk, 'prompts', 'settings.json'), VSBuffer.fromString('{}'));
        await testObject.del(joinPath(userDataProfilesService.defaultProfile.promptsHome, 'settings.json'));
        const exists = await testObject.exists(joinPath(userDataHomeOnDisk, 'prompts', 'settings.json'));
        assert.strictEqual(exists, false);
    });

    test('resolve folder', async () => {
        await testObject.createFolder(joinPath(userDataHomeOnDisk, 'prompts'));
        await testObject.writeFile(joinPath(userDataHomeOnDisk, 'prompts', 'settings.json'), VSBuffer.fromString('{}'));
        const result = await testObject.resolve(userDataProfilesService.defaultProfile.promptsHome);
        assert.ok(result.isDirectory);
        assert.ok(result.children !== undefined);
        assert.strictEqual(result.children.length, 1);
        assert.strictEqual(
            result.children[0].resource.toString(),
            joinPath(userDataProfilesService.defaultProfile.promptsHome, 'settings.json').toString()
        );
    });

    test('read backup file', async () => {
        await testObject.writeFile(joinPath(backupWorkspaceHomeOnDisk, 'backup.json'), VSBuffer.fromString('{}'));
        const result = await testObject.readFile(
            joinPath(
                backupWorkspaceHomeOnDisk.with({ scheme: environmentService.userRoamingDataHome.scheme }),
                `backup.json`
            )
        );
        assert.strictEqual(result.value.toString(), '{}');
    });

    test('create backup file', async () => {
        await testObject.createFile(
            joinPath(
                backupWorkspaceHomeOnDisk.with({ scheme: environmentService.userRoamingDataHome.scheme }),
                `backup.json`
            ),
            VSBuffer.fromString('{}')
        );
        const result = await testObject.readFile(joinPath(backupWorkspaceHomeOnDisk, 'backup.json'));
        assert.strictEqual(result.value.toString(), '{}');
    });

    test('write backup file', async () => {
        await testObject.writeFile(joinPath(backupWorkspaceHomeOnDisk, 'backup.json'), VSBuffer.fromString('{}'));
        await testObject.writeFile(
            joinPath(
                backupWorkspaceHomeOnDisk.with({ scheme: environmentService.userRoamingDataHome.scheme }),
                `backup.json`
            ),
            VSBuffer.fromString('{a:1}')
        );
        const result = await testObject.readFile(joinPath(backupWorkspaceHomeOnDisk, 'backup.json'));
        assert.strictEqual(result.value.toString(), '{a:1}');
    });

    test('resolve backups folder', async () => {
        await testObject.writeFile(joinPath(backupWorkspaceHomeOnDisk, 'backup.json'), VSBuffer.fromString('{}'));
        const result = await testObject.resolve(
            backupWorkspaceHomeOnDisk.with({ scheme: environmentService.userRoamingDataHome.scheme })
        );
        assert.ok(result.isDirectory);
        assert.ok(result.children !== undefined);
        assert.strictEqual(result.children.length, 1);
        assert.strictEqual(
            result.children[0].resource.toString(),
            joinPath(
                backupWorkspaceHomeOnDisk.with({ scheme: environmentService.userRoamingDataHome.scheme }),
                `backup.json`
            ).toString()
        );
    });
});

class TestFileSystemProvider
    implements
        IFileSystemProviderWithFileReadWriteCapability,
        IFileSystemProviderWithOpenReadWriteCloseCapability,
        IFileSystemProviderWithFileReadStreamCapability
{
    constructor(readonly onDidChangeFile: Event<readonly IFileChange[]>) {}

    readonly capabilities: FileSystemProviderCapabilities = FileSystemProviderCapabilities.FileReadWrite;

    readonly onDidChangeCapabilities: Event<void> = Event.None;

    watch(): IDisposable {
        return Disposable.None;
    }

    stat(): Promise<IStat> {
        throw new Error('Not Supported');
    }

    mkdir(_resource: URI): Promise<void> {
        throw new Error('Not Supported');
    }

    rename(): Promise<void> {
        throw new Error('Not Supported');
    }

    readFile(_resource: URI): Promise<Uint8Array> {
        throw new Error('Not Supported');
    }

    readdir(_resource: URI): Promise<[string, FileType][]> {
        throw new Error('Not Supported');
    }

    writeFile(): Promise<void> {
        throw new Error('Not Supported');
    }

    delete(): Promise<void> {
        throw new Error('Not Supported');
    }
    open(_resource: URI, _opts: IFileOpenOptions): Promise<number> {
        throw new Error('Not Supported');
    }
    close(_fd: number): Promise<void> {
        throw new Error('Not Supported');
    }
    read(_fd: number, _pos: number, _data: Uint8Array, _offset: number, _length: number): Promise<number> {
        throw new Error('Not Supported');
    }
    write(_fd: number, _pos: number, _data: Uint8Array, _offset: number, _length: number): Promise<number> {
        throw new Error('Not Supported');
    }

    readFileStream(
        _resource: URI,
        _opts: IFileReadStreamOptions,
        _token: CancellationToken
    ): ReadableStreamEvents<Uint8Array> {
        throw new Error('Method not implemented.');
    }
}

suite('FileUserDataProvider - Watching', () => {
    let testObject: FileUserDataProvider;
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();
    const rootFileResource = joinPath(ROOT, 'User');
    const rootUserDataResource = rootFileResource.with({ scheme: Schemas.vscodeUserData });

    let fileEventEmitter: Emitter<readonly IFileChange[]>;

    setup(() => {
        const logService = new NullLogService();
        const fileService = disposables.add(new FileService(logService));
        const environmentService = new TestEnvironmentService(rootFileResource);
        const uriIdentityService = disposables.add(new UriIdentityService(fileService));
        const userDataProfilesService = disposables.add(
            new UserDataProfilesService(environmentService, fileService, uriIdentityService, logService)
        );

        fileEventEmitter = disposables.add(new Emitter<readonly IFileChange[]>());
        testObject = disposables.add(
            new FileUserDataProvider(
                rootFileResource.scheme,
                new TestFileSystemProvider(fileEventEmitter.event),
                Schemas.vscodeUserData,
                userDataProfilesService,
                uriIdentityService,
                new NullLogService()
            )
        );
    });

    test('file added change event', (done) => {
        disposables.add(testObject.watch(rootUserDataResource, { excludes: [], recursive: false }));
        const expected = joinPath(rootUserDataResource, 'settings.json');
        const target = joinPath(rootFileResource, 'settings.json');
        disposables.add(
            testObject.onDidChangeFile((e) => {
                if (isEqual(e[0].resource, expected) && e[0].type === FileChangeType.ADDED) {
                    done();
                }
            })
        );
        fileEventEmitter.fire([{ resource: target, type: FileChangeType.ADDED }]);
    });

    test('file updated change event', (done) => {
        disposables.add(testObject.watch(rootUserDataResource, { excludes: [], recursive: false }));
        const expected = joinPath(rootUserDataResource, 'settings.json');
        const target = joinPath(rootFileResource, 'settings.json');
        disposables.add(
            testObject.onDidChangeFile((e) => {
                if (isEqual(e[0].resource, expected) && e[0].type === FileChangeType.UPDATED) {
                    done();
                }
            })
        );
        fileEventEmitter.fire([{ resource: target, type: FileChangeType.UPDATED }]);
    });

    test('file deleted change event', (done) => {
        disposables.add(testObject.watch(rootUserDataResource, { excludes: [], recursive: false }));
        const expected = joinPath(rootUserDataResource, 'settings.json');
        const target = joinPath(rootFileResource, 'settings.json');
        disposables.add(
            testObject.onDidChangeFile((e) => {
                if (isEqual(e[0].resource, expected) && e[0].type === FileChangeType.DELETED) {
                    done();
                }
            })
        );
        fileEventEmitter.fire([{ resource: target, type: FileChangeType.DELETED }]);
    });

    test('file under folder created change event', (done) => {
        disposables.add(testObject.watch(rootUserDataResource, { excludes: [], recursive: false }));
        const expected = joinPath(rootUserDataResource, 'prompts', 'settings.json');
        const target = joinPath(rootFileResource, 'prompts', 'settings.json');
        disposables.add(
            testObject.onDidChangeFile((e) => {
                if (isEqual(e[0].resource, expected) && e[0].type === FileChangeType.ADDED) {
                    done();
                }
            })
        );
        fileEventEmitter.fire([{ resource: target, type: FileChangeType.ADDED }]);
    });

    test('file under folder updated change event', (done) => {
        disposables.add(testObject.watch(rootUserDataResource, { excludes: [], recursive: false }));
        const expected = joinPath(rootUserDataResource, 'prompts', 'settings.json');
        const target = joinPath(rootFileResource, 'prompts', 'settings.json');
        disposables.add(
            testObject.onDidChangeFile((e) => {
                if (isEqual(e[0].resource, expected) && e[0].type === FileChangeType.UPDATED) {
                    done();
                }
            })
        );
        fileEventEmitter.fire([{ resource: target, type: FileChangeType.UPDATED }]);
    });

    test('file under folder deleted change event', (done) => {
        disposables.add(testObject.watch(rootUserDataResource, { excludes: [], recursive: false }));
        const expected = joinPath(rootUserDataResource, 'prompts', 'settings.json');
        const target = joinPath(rootFileResource, 'prompts', 'settings.json');
        disposables.add(
            testObject.onDidChangeFile((e) => {
                if (isEqual(e[0].resource, expected) && e[0].type === FileChangeType.DELETED) {
                    done();
                }
            })
        );
        fileEventEmitter.fire([{ resource: target, type: FileChangeType.DELETED }]);
    });

    test('event is not triggered if not watched', () => {
        const target = joinPath(rootFileResource, 'settings.json');
        let triggered = false;
        disposables.add(testObject.onDidChangeFile(() => (triggered = true)));
        fileEventEmitter.fire([{ resource: target, type: FileChangeType.DELETED }]);
        if (triggered) {
            assert.fail('event should not be triggered');
        }
    });

    test('event is not triggered if not watched 2', () => {
        disposables.add(testObject.watch(rootUserDataResource, { excludes: [], recursive: false }));
        const target = joinPath(dirname(rootFileResource), 'settings.json');
        let triggered = false;
        disposables.add(testObject.onDidChangeFile(() => (triggered = true)));
        fileEventEmitter.fire([{ resource: target, type: FileChangeType.DELETED }]);
        if (triggered) {
            assert.fail('event should not be triggered');
        }
    });
});
