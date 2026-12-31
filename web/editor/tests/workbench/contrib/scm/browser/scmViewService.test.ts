/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { timeout } from '@vswork/core/common/async.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { autorun } from '@vswork/core/common/observable.js';
import { isEqualOrParent } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { runWithFakedTimers } from '@vswork/core/tests/common/timeTravelScheduler.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IConfigurationChangeEvent } from '@vswork/platform/configuration/common/configuration.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { StorageScope, StorageTarget, WillSaveStateReason } from '@vswork/platform/storage/common/storage.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { MockContextKeyService } from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { SCMMenus } from '../../../../../../src/vs/workbench/contrib/scm/browser/menus.js';
import { SCMViewService } from '../../../../../../src/vs/workbench/contrib/scm/browser/scmViewService.js';
import { ISCMProvider, ISCMRepository, ISCMService } from '../../../../../../src/vs/workbench/contrib/scm/common/scm.js';
import { IEditorService } from '../../../../../../src/vs/workbench/services/editor/common/editorService.js';
import { IExtensionService } from '../../../../../../src/vs/workbench/services/extensions/common/extensions.js';
import { TestFileEditorInput, workbenchInstantiationService } from '../../../browser/workbenchTestServices.js';
import { TestStorageService } from '../../../common/workbenchTestServices.js';

suite('SCMViewService', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    test('active repository follows the active editor when its repository is opened after the editor', () =>
        runWithFakedTimers({ useFakeTimers: true }, () => {
            const instantiationService = workbenchInstantiationService(undefined, disposables);

            const repositories: ISCMRepository[] = [];
            const onDidAddRepository = disposables.add(new Emitter<ISCMRepository>());
            instantiationService.stub(
                ISCMService,
                new (class extends mock<ISCMService>() {
                    override readonly repositories = repositories;
                    override readonly onDidAddRepository = onDidAddRepository.event;
                    override readonly onDidRemoveRepository = Event.None;
                    override getRepository(idOrResource: string | URI): ISCMRepository | undefined {
                        return repositories.find(
                            (r) => URI.isUri(idOrResource) && isEqualOrParent(idOrResource, r.provider.rootUri!)
                        );
                    }
                })()
            );

            const activeEditor = disposables.add(
                new TestFileEditorInput(URI.file('/repositoryB/file.txt'), 'testEditor')
            );
            instantiationService.stub(
                IEditorService,
                new (class extends mock<IEditorService>() {
                    override readonly activeEditor = activeEditor;
                    override readonly onDidActiveEditorChange = Event.None;
                })()
            );

            const scmViewService = disposables.add(instantiationService.createInstance(SCMViewService));

            // The menus are not disposed by the view service since it is a singleton
            const menus = disposables.add(scmViewService.menus as SCMMenus);
            disposables.add(menus.titleMenu);

            const activeRepositories: (string | undefined)[] = [];
            disposables.add(
                autorun((reader) => {
                    activeRepositories.push(scmViewService.activeRepository.read(reader)?.repository.id);
                })
            );

            const addRepository = (id: string) => {
                const provider = new (class extends mock<ISCMProvider>() {
                    override readonly id = id;
                    override readonly providerId = 'test';
                    override readonly label = id;
                    override readonly rootUri = URI.file(`/${id}`);
                })();
                const repository = new (class extends mock<ISCMRepository>() {
                    override readonly id = id;
                    override readonly provider = provider;
                })();

                repositories.push(repository);
                onDidAddRepository.fire(repository);
            };

            addRepository('repositoryA');
            addRepository('repositoryB');

            assert.deepStrictEqual(activeRepositories, [undefined, 'repositoryA', 'repositoryB']);
            return Promise.resolve();
        }));

    function createRepository(id: string): ISCMRepository {
        const provider = new (class extends mock<ISCMProvider>() {
            override readonly providerId = 'git';
            override readonly label = 'Git';
            override readonly rootUri = URI.file(`/${id}`);
        })();

        return new (class extends mock<ISCMRepository>() {
            override readonly id = id;
            override readonly provider = provider;
        })();
    }

    for (const flushStorage of [false, true]) {
        test(`keeps a previously hidden repository hidden when it is added after loading finished${flushStorage ? ' and storage was flushed' : ''}`, () =>
            runWithFakedTimers({}, async () => {
                const onDidAddRepository = disposables.add(new Emitter<ISCMRepository>());
                const scmService = new (class extends mock<ISCMService>() {
                    override readonly onDidAddRepository = onDidAddRepository.event;
                    override readonly onDidRemoveRepository = Event.None;
                    override readonly repositories = [];
                })();

                const editorService = new (class extends mock<IEditorService>() {
                    override readonly onDidActiveEditorChange = Event.None;
                })();

                const extensionService = new (class extends mock<IExtensionService>() {
                    override readonly onWillStop = Event.None;
                })();

                const instantiationService = new (class extends mock<IInstantiationService>() {
                    override createInstance = (() => ({})) as IInstantiationService['createInstance'];
                })();

                const parent = createRepository('parent');
                const submodule = createRepository('parent/submodule');
                const newRepository = createRepository('new');

                const storageService = disposables.add(new TestStorageService());
                storageService.store(
                    'scm:view:visibleRepositories',
                    JSON.stringify({
                        all: [parent, submodule].map((r) => `git:Git:${r.provider.rootUri!.toString()}`),
                        visible: [0],
                        sortKey: 'discoveryTime'
                    }),
                    StorageScope.WORKSPACE,
                    StorageTarget.MACHINE
                );

                const scmViewService = new SCMViewService(
                    scmService,
                    new MockContextKeyService(),
                    editorService,
                    extensionService,
                    instantiationService,
                    new TestConfigurationService({ scm: { repositories: { selectionMode: 'multiple' } } }),
                    storageService,
                    new (mock<IWorkspaceContextService>())()
                );

                onDidAddRepository.fire(parent);

                // Repositories finish loading 5s after the last repository was added
                await timeout(5000);

                if (flushStorage) {
                    storageService.testEmitWillSaveState(WillSaveStateReason.NONE);
                }

                onDidAddRepository.fire(submodule);
                onDidAddRepository.fire(newRepository);

                assert.deepStrictEqual(
                    scmViewService.visibleRepositories.map((r) => r.id),
                    ['parent', 'new']
                );

                scmViewService.dispose();
            }));
    }

    test('notifies when a repository that is not in the previous state is added during restoration in single selection mode', () =>
        runWithFakedTimers({}, () => {
            const onDidAddRepository = disposables.add(new Emitter<ISCMRepository>());
            const scmService = new (class extends mock<ISCMService>() {
                override readonly onDidAddRepository = onDidAddRepository.event;
                override readonly onDidRemoveRepository = Event.None;
                override readonly repositories = [];
            })();

            const editorService = new (class extends mock<IEditorService>() {
                override readonly onDidActiveEditorChange = Event.None;
            })();

            const extensionService = new (class extends mock<IExtensionService>() {
                override readonly onWillStop = Event.None;
            })();

            const instantiationService = new (class extends mock<IInstantiationService>() {
                override createInstance = (() => ({})) as IInstantiationService['createInstance'];
            })();

            const restored = createRepository('restored');
            const newRepository = createRepository('new');

            const storageService = disposables.add(new TestStorageService());
            storageService.store(
                'scm:view:visibleRepositories',
                JSON.stringify({
                    all: [`git:Git:${restored.provider.rootUri!.toString()}`],
                    visible: [0],
                    sortKey: 'path'
                }),
                StorageScope.WORKSPACE,
                StorageTarget.MACHINE
            );

            const scmViewService = new SCMViewService(
                scmService,
                new MockContextKeyService(),
                editorService,
                extensionService,
                instantiationService,
                new TestConfigurationService({ scm: { repositories: { selectionMode: 'single' } } }),
                storageService,
                new (mock<IWorkspaceContextService>())()
            );

            const notifiedRepositories: string[][] = [];
            disposables.add(
                scmViewService.onDidChangeRepositories(() =>
                    notifiedRepositories.push(scmViewService.repositories.map((r) => r.id))
                )
            );

            // The new repository is added while the repositories are still loading, after the restored one was selected
            onDidAddRepository.fire(restored);
            onDidAddRepository.fire(newRepository);

            assert.deepStrictEqual(
                { notifiedRepositories, visible: scmViewService.visibleRepositories.map((r) => r.id) },
                { notifiedRepositories: [['restored'], ['new', 'restored']], visible: ['restored'] }
            );

            scmViewService.dispose();
            return Promise.resolve();
        }));

    test('shows structural changes while they are enabled, unless they are hidden in the workspace, also by another window', () =>
        runWithFakedTimers({}, async () => {
            const configurationService = new TestConfigurationService({ 'scm.structuralDiff.enabled': false });
            const storageService = disposables.add(new TestStorageService());
            const scmViewService = new SCMViewService(
                new (class extends mock<ISCMService>() {
                    override readonly onDidAddRepository = Event.None;
                    override readonly onDidRemoveRepository = Event.None;
                    override readonly repositories = [];
                })(),
                new MockContextKeyService(),
                new (class extends mock<IEditorService>() {
                    override readonly onDidActiveEditorChange = Event.None;
                })(),
                new (class extends mock<IExtensionService>() {
                    override readonly onWillStop = Event.None;
                })(),
                new (class extends mock<IInstantiationService>() {
                    override createInstance = (() => ({})) as IInstantiationService['createInstance'];
                })(),
                configurationService,
                storageService,
                new (mock<IWorkspaceContextService>())()
            );
            const states: boolean[] = [];
            disposables.add(
                autorun((reader) => {
                    states.push(scmViewService.showStructuralDiff.read(reader));
                })
            );

            await configurationService.setUserConfiguration('scm.structuralDiff.enabled', true);
            configurationService.onDidChangeConfigurationEmitter.fire(
                upcastPartial<IConfigurationChangeEvent>({
                    affectsConfiguration: (key) => key === 'scm.structuralDiff.enabled'
                })
            );
            storageService.store('scm.showStructuralDiff', false, StorageScope.WORKSPACE, StorageTarget.USER);
            scmViewService.setShowStructuralDiff(true);

            assert.deepStrictEqual(
                { states, stored: storageService.getBoolean('scm.showStructuralDiff', StorageScope.WORKSPACE) },
                { states: [false, true, false, true], stored: true }
            );
            scmViewService.dispose();
        }));

    test('sorts repositories by full path, keeping nested repositories after their parent', () =>
        runWithFakedTimers({ useFakeTimers: true }, () => {
            const instantiationService = workbenchInstantiationService(
                { configurationService: () => new TestConfigurationService({ 'scm.repositories.sortOrder': 'path' }) },
                disposables
            );

            const repositories = [
                '/ws/a',
                '/ws/b',
                '/ws/a/common1',
                '/ws/a/x',
                '/ws/a/common1/foo',
                '/ws/a/common1/foo/bar',
                '/ws/a/x/common2',
                '/ws/b/common1',
                '/ws/b/y',
                '/ws/b/common1/foo',
                '/ws/b/y/common2'
            ].map(
                (path) =>
                    new (class extends mock<ISCMRepository>() {
                        override readonly id = path;
                        override readonly provider = new (class extends mock<ISCMProvider>() {
                            override readonly id = path;
                            override readonly providerId = 'git';
                            override readonly label = 'Git';
                            override readonly rootUri = URI.file(path);
                        })();
                    })()
            );

            instantiationService.stub(
                ISCMService,
                new (class extends mock<ISCMService>() {
                    override readonly repositories = repositories;
                    override readonly onDidAddRepository = Event.None;
                    override readonly onDidRemoveRepository = Event.None;
                    override getRepository(): ISCMRepository | undefined {
                        return undefined;
                    }
                })()
            );
            instantiationService.stub(
                IEditorService,
                new (class extends mock<IEditorService>() {
                    override readonly activeEditor = undefined;
                    override readonly onDidActiveEditorChange = Event.None;
                })()
            );

            const scmViewService = disposables.add(instantiationService.createInstance(SCMViewService));
            const menus = disposables.add(scmViewService.menus as SCMMenus);
            disposables.add(menus.titleMenu);

            assert.deepStrictEqual(
                scmViewService.repositories.map((r) => r.provider.rootUri?.path),
                [
                    '/ws/a',
                    '/ws/a/common1',
                    '/ws/a/common1/foo',
                    '/ws/a/common1/foo/bar',
                    '/ws/a/x',
                    '/ws/a/x/common2',
                    '/ws/b',
                    '/ws/b/common1',
                    '/ws/b/common1/foo',
                    '/ws/b/y',
                    '/ws/b/y/common2'
                ]
            );
            return Promise.resolve();
        }));
});
