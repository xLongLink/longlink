/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Event } from '@vswork/core/common/event.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { joinPath } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IDialogService, IPrompt } from '@vswork/platform/dialogs/common/dialogs.js';
import { IEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '@vswork/platform/files/common/inMemoryFilesystemProvider.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IProgressService } from '@vswork/platform/progress/common/progress.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { NullTelemetryService } from '@vswork/platform/telemetry/common/telemetryUtils.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { MockContextKeyService } from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';
import { TestNotificationService } from '@vswork/platform/tests/notification/common/testNotificationService.js';
import { testIWorkspace } from '@vswork/platform/tests/workspace/common/testWorkspace.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { UriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentityService.js';
import { IUserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfile.js';
import { IEditSessionIdentityService } from '@vswork/platform/workspace/common/editSessions.js';
import { IWorkspaceContextService, WorkbenchState } from '@vswork/platform/workspace/common/workspace.js';
import * as sinon from 'sinon';

import { IViewDescriptorService } from '../../../../../../src/vs/workbench/common/views.js';
import { EditSessionsContribution } from '../../../../../../src/vs/workbench/contrib/editSessions/browser/editSessions.contribution.js';
import {
    ChangeType,
    FileType,
    IEditSessionsLogService,
    IEditSessionsStorageService
} from '../../../../../../src/vs/workbench/contrib/editSessions/common/editSessions.js';
import { ISCMService } from '../../../../../../src/vs/workbench/contrib/scm/common/scm.js';
import { SCMService } from '../../../../../../src/vs/workbench/contrib/scm/common/scmService.js';
import { IEditorService, ISaveAllEditorsOptions } from '../../../../../../src/vs/workbench/services/editor/common/editorService.js';
import { IExtensionService } from '../../../../../../src/vs/workbench/services/extensions/common/extensions.js';
import { ILifecycleService } from '../../../../../../src/vs/workbench/services/lifecycle/common/lifecycle.js';
import { ProgressService } from '../../../../../../src/vs/workbench/services/progress/browser/progressService.js';
import { IRemoteAgentService } from '../../../../../../src/vs/workbench/services/remote/common/remoteAgentService.js';
import {
    IWorkspaceIdentityService,
    WorkspaceIdentityService
} from '../../../../../../src/vs/workbench/services/workspaces/common/workspaceIdentityService.js';
import { TestEnvironmentService } from '../../../browser/workbenchTestServices.js';
import { TestStorageService } from '../../../common/workbenchTestServices.js';

const folderName = 'test-folder';
const folderUri = URI.file(`/${folderName}`);

suite('Edit session sync', () => {
    let instantiationService: TestInstantiationService;
    let editSessionsContribution: EditSessionsContribution;
    let fileService: FileService;
    let sandbox: sinon.SinonSandbox;

    const disposables = new DisposableStore();

    suiteSetup(() => {
        sandbox = sinon.createSandbox();

        instantiationService = new TestInstantiationService();

        // Set up filesystem
        const logService = new NullLogService();
        fileService = disposables.add(new FileService(logService));
        const fileSystemProvider = disposables.add(new InMemoryFileSystemProvider());
        fileService.registerProvider(Schemas.file, fileSystemProvider);

        // Stub out all services
        instantiationService.stub(IEditSessionsLogService, logService);
        instantiationService.stub(IFileService, fileService);
        instantiationService.stub(
            ILifecycleService,
            new (class extends mock<ILifecycleService>() {
                override onWillShutdown = Event.None;
            })()
        );
        instantiationService.stub(INotificationService, new TestNotificationService());
        instantiationService.stub(IProductService, {
            'editSessions.store': { url: 'https://test.com', canSwitch: true, authenticationProviders: {} }
        });
        instantiationService.stub(IStorageService, new TestStorageService());
        instantiationService.stub(IUriIdentityService, new UriIdentityService(fileService));
        instantiationService.stub(
            IEditSessionsStorageService,
            new (class extends mock<IEditSessionsStorageService>() {
                override onDidSignIn = Event.None;
                override onDidSignOut = Event.None;
            })()
        );
        instantiationService.stub(
            IExtensionService,
            new (class extends mock<IExtensionService>() {
                override onDidChangeExtensions = Event.None;
            })()
        );
        instantiationService.stub(IProgressService, ProgressService);
        instantiationService.stub(ISCMService, SCMService);
        instantiationService.stub(IEnvironmentService, TestEnvironmentService);
        instantiationService.stub(ITelemetryService, NullTelemetryService);
        instantiationService.stub(
            IDialogService,
            new (class extends mock<IDialogService>() {
                override prompt<T>(prompt: IPrompt<T>) {
                    return asPromise(() => {
                        const result = prompt.buttons?.[0].run({ checkboxChecked: false });
                        return { result };
                    });
                }
                override confirm() {
                    return Promise.resolve({ confirmed: false });
                }
            })()
        );
        instantiationService.stub(
            IRemoteAgentService,
            new (class extends mock<IRemoteAgentService>() {
                override getEnvironment() {
                    return Promise.resolve(null);
                }
            })()
        );
        instantiationService.stub(
            IConfigurationService,
            new TestConfigurationService({ workbench: { experimental: { editSessions: { enabled: true } } } })
        );
        instantiationService.stub(
            IWorkspaceContextService,
            new (class extends mock<IWorkspaceContextService>() {
                override getWorkspace() {
                    return testIWorkspace({
                        id: 'workspace-id',
                        folders: [
                            {
                                uri: folderUri,
                                name: folderName,
                                index: 0,
                                toResource: (relativePath: string) => joinPath(folderUri, relativePath)
                            }
                        ]
                    });
                }
                override getWorkbenchState() {
                    return WorkbenchState.FOLDER;
                }
            })()
        );

        // Stub repositories
        instantiationService.stub(ISCMService, '_repositories', new Map());
        instantiationService.stub(IContextKeyService, new MockContextKeyService());
        instantiationService.stub(
            IThemeService,
            new (class extends mock<IThemeService>() {
                override onDidColorThemeChange = Event.None;
                override onDidFileIconThemeChange = Event.None;
            })()
        );
        instantiationService.stub(IViewDescriptorService, { onDidChangeLocation: Event.None });
        instantiationService.stub(
            ITextModelService,
            new (class extends mock<ITextModelService>() {
                override registerTextModelContentProvider = () => ({ dispose: () => {} });
            })()
        );
        instantiationService.stub(
            IEditorService,
            new (class extends mock<IEditorService>() {
                override saveAll = (_options: ISaveAllEditorsOptions) => {
                    return Promise.resolve({ success: true, editors: [] });
                };
            })()
        );
        instantiationService.stub(
            IEditSessionIdentityService,
            new (class extends mock<IEditSessionIdentityService>() {
                override getEditSessionIdentifier() {
                    return Promise.resolve('test-identity');
                }
            })()
        );
        instantiationService.set(
            IWorkspaceIdentityService,
            instantiationService.createInstance(WorkspaceIdentityService)
        );
        instantiationService.stub(
            IUserDataProfilesService,
            new (class extends mock<IUserDataProfilesService>() {
                override defaultProfile = {
                    id: 'default',
                    name: 'Default',
                    isDefault: true,
                    location: URI.file('location'),
                    globalStorageHome: URI.file('globalStorageHome'),
                    settingsResource: URI.file('settingsResource'),
                    keybindingsResource: URI.file('keybindingsResource'),
                    tasksResource: URI.file('tasksResource'),
                    mcpResource: URI.file('mcp.json'),
                    languageModelsResource: URI.file('chatLanguageModels.json'),
                    promptsHome: URI.file('promptsHome'),
                    extensionsResource: URI.file('extensionsResource'),
                    cacheHome: URI.file('cacheHome'),
                    agentPluginsHome: URI.file('agentPluginsHome')
                };
            })()
        );

        editSessionsContribution = instantiationService.createInstance(EditSessionsContribution);
    });

    teardown(() => {
        sinon.restore();
        disposables.clear();
    });

    suiteTeardown(() => {
        editSessionsContribution.dispose();
        disposables.dispose();
    });

    test('Can apply edit session', async function () {
        const fileUri = joinPath(folderUri, 'dir1', 'README.md');
        const fileContents = '# readme';
        const editSession = {
            version: 1,
            folders: [
                {
                    name: folderName,
                    workingChanges: [
                        {
                            relativeFilePath: 'dir1/README.md',
                            fileType: FileType.File,
                            contents: fileContents,
                            type: ChangeType.Addition
                        }
                    ]
                }
            ]
        };

        // Stub sync service to return edit session data
        const readStub = sandbox.stub().returns({ content: JSON.stringify(editSession), ref: '0' });
        instantiationService.stub(IEditSessionsStorageService, 'read', readStub);

        // Create root folder
        await fileService.createFolder(folderUri);

        // Resume edit session
        await editSessionsContribution.resumeEditSession();

        // Verify edit session was correctly applied
        assert.equal((await fileService.readFile(fileUri)).value.toString(), fileContents);
    });

    test('Path traversal in edit session is blocked (posix)', async function () {
        const escapedUri = joinPath(folderUri, '..', 'PROBE_escape');
        const editSession = {
            version: 1,
            folders: [
                {
                    name: folderName,
                    workingChanges: [
                        {
                            relativeFilePath: '../../PROBE_escape',
                            fileType: FileType.File,
                            contents: 'escaped',
                            type: ChangeType.Addition
                        }
                    ]
                }
            ]
        };

        const readStub = sandbox.stub().returns({ content: JSON.stringify(editSession), ref: '0' });
        instantiationService.stub(IEditSessionsStorageService, 'read', readStub);

        await fileService.createFolder(folderUri);
        await editSessionsContribution.resumeEditSession();

        assert.strictEqual(await fileService.exists(escapedUri), false);
    });

    test('Path traversal in edit session is blocked (windows-style backslash)', async function () {
        const escapedUri = joinPath(folderUri, '..', 'PROBE_escape_win');
        const editSession = {
            version: 1,
            folders: [
                {
                    name: folderName,
                    workingChanges: [
                        {
                            relativeFilePath: '..\\..\\PROBE_escape_win',
                            fileType: FileType.File,
                            contents: 'escaped',
                            type: ChangeType.Addition
                        }
                    ]
                }
            ]
        };

        const readStub = sandbox.stub().returns({ content: JSON.stringify(editSession), ref: '0' });
        instantiationService.stub(IEditSessionsStorageService, 'read', readStub);

        await fileService.createFolder(folderUri);
        await editSessionsContribution.resumeEditSession();

        assert.strictEqual(await fileService.exists(escapedUri), false);
    });

    test('Valid change is applied while traversal sibling is blocked', async function () {
        const validFileUri = joinPath(folderUri, 'dir1', 'README.md');
        const escapedUri = joinPath(folderUri, '..', 'PROBE_escape_mixed');
        const fileContents = '# readme';
        const editSession = {
            version: 1,
            folders: [
                {
                    name: folderName,
                    workingChanges: [
                        {
                            relativeFilePath: 'dir1/README.md',
                            fileType: FileType.File,
                            contents: fileContents,
                            type: ChangeType.Addition
                        },
                        {
                            relativeFilePath: '../../PROBE_escape_mixed',
                            fileType: FileType.File,
                            contents: 'escaped',
                            type: ChangeType.Addition
                        }
                    ]
                }
            ]
        };

        const readStub = sandbox.stub().returns({ content: JSON.stringify(editSession), ref: '0' });
        instantiationService.stub(IEditSessionsStorageService, 'read', readStub);

        await fileService.createFolder(folderUri);
        await editSessionsContribution.resumeEditSession();

        assert.strictEqual((await fileService.readFile(validFileUri)).value.toString(), fileContents);
        assert.strictEqual(await fileService.exists(escapedUri), false);
    });

    test('Edit session not stored if there are no edits', async function () {
        const writeStub = sandbox.stub();
        instantiationService.stub(IEditSessionsStorageService, 'write', writeStub);

        // Create root folder
        await fileService.createFolder(folderUri);

        await editSessionsContribution.storeEditSession(true, CancellationToken.None);

        // Verify that we did not attempt to write the edit session
        assert.equal(writeStub.called, false);
    });

    ensureNoDisposablesAreLeakedInTestSuite();
});
