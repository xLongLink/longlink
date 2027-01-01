/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { DeferredPromise, timeout } from '@/vs/base/common/async.js';
import { Event } from '@/vs/base/common/event.js';
import { mock } from '@web/tests/editor/core/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/tests/editor/core/common/utils.js';
import {
    ConfigurationTarget,
    IConfigurationOverrides,
    IConfigurationValue
} from '@/vs/platform/configuration/common/configuration.js';
import { Registry } from '@/vs/platform/registry/common/platform.js';
import { TestConfigurationService } from '@web/tests/editor/platform/configuration/common/testConfigurationService.js';
import { testIWorkspace } from '@web/tests/editor/platform/workspace/common/testWorkspace.js';
import { IWorkspaceContextService, WorkbenchState } from '@/vs/platform/workspace/common/workspace.js';

import {
    ConfigurationKeyValuePairs,
    ConfigurationMigration,
    ConfigurationMigrationWorkbenchContribution,
    Extensions,
    IConfigurationMigrationRegistry
} from '@/vs/workbench/common/configuration.js';
import { TestContextService } from '@web/tests/editor/workbench/common/workbenchTestServices.js';

suite('ConfigurationMigrationWorkbenchContribution', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    test('folder migrations see completed user settings writes', async () => {
        const key = 'configurationMigration.test.folderOrder';
        Registry.as<IConfigurationMigrationRegistry>(Extensions.ConfigurationMigration).registerConfigurationMigrations(
            [{ key, migrateFn: () => ({ value: 'updated' }) }]
        );

        let value = 'original';
        const folderValue = new DeferredPromise<string>();
        const configuration = new (class extends TestConfigurationService {
            override inspect<T>(name: string, overrides?: IConfigurationOverrides): IConfigurationValue<T> {
                if (name !== key) {
                    return {};
                }
                if (overrides?.resource) {
                    void folderValue.complete(value);
                    return {};
                }
                return { user: { value: value as T } };
            }

            override async updateValue(_key: string, next: unknown): Promise<void> {
                await timeout(0);
                value = String(next);
            }
        })();
        disposables.add(new ConfigurationMigrationWorkbenchContribution(configuration, new TestContextService()));
        assert.strictEqual(await folderValue.p, 'updated');
    });

    async function migrate(includeApplication: boolean | undefined): Promise<ConfigurationTarget[]> {
        const key = includeApplication
            ? 'configurationMigration.test.application'
            : 'configurationMigration.test.default';
        const migration = {
            key,
            includeApplication,
            migrateFn: (value) => ({ value })
        } satisfies ConfigurationMigration;
        Registry.as<IConfigurationMigrationRegistry>(Extensions.ConfigurationMigration).registerConfigurationMigrations(
            [migration]
        );

        const targets: ConfigurationTarget[] = [];
        const completed = new DeferredPromise<void>();
        const configurationService = new (class extends TestConfigurationService {
            override inspect<T>(inspectKey: string): IConfigurationValue<T> {
                return inspectKey === key
                    ? { application: { value: 'application' as T }, user: { value: 'user' as T } }
                    : {};
            }

            override updateValue(
                _key: string,
                _value: unknown,
                _overrides?: unknown,
                target?: ConfigurationTarget
            ): Promise<void> {
                assert.notStrictEqual(target, undefined, 'expected updateValue to be called with a target');
                targets.push(target!);
                if (targets.length === (includeApplication ? 2 : 1)) {
                    void completed.complete();
                }
                return Promise.resolve();
            }
        })();
        const workspaceService = new (class extends mock<IWorkspaceContextService>() {
            override readonly onDidChangeWorkspaceFolders = Event.None;
            override getWorkbenchState(): WorkbenchState {
                return WorkbenchState.EMPTY;
            }
            override getWorkspace() {
                return testIWorkspace({ id: 'test', folders: [] });
            }
        })();

        disposables.add(new ConfigurationMigrationWorkbenchContribution(configurationService, workspaceService));
        await completed.p;
        return targets;
    }

    test('excludes application configuration by default', async () => {
        assert.deepStrictEqual(await migrate(undefined), [ConfigurationTarget.USER]);
    });

    test('includes application configuration when the migration opts in', async () => {
        assert.deepStrictEqual(await migrate(true), [ConfigurationTarget.APPLICATION, ConfigurationTarget.USER]);
    });

    test('migrates a value of the remote user settings in the remote user settings when the migration migrates user settings separately', async () => {
        const key = 'configurationMigration.test.remoteUser';
        Registry.as<IConfigurationMigrationRegistry>(Extensions.ConfigurationMigration).registerConfigurationMigrations(
            [
                {
                    key,
                    migrateUserSettingsSeparately: true,
                    migrateFn: (value) => [
                        [key, { value: undefined }],
                        [`${key}.new`, { value }]
                    ]
                }
            ]
        );

        const updates: { key: string; value: unknown; target: ConfigurationTarget | undefined }[] = [];
        const completed = new DeferredPromise<void>();
        const configurationService = new (class extends TestConfigurationService {
            override inspect<T>(inspectKey: string): IConfigurationValue<T> {
                return inspectKey === key
                    ? { user: { value: 'remote' as T }, userRemote: { value: 'remote' as T } }
                    : {};
            }

            override updateValue(
                updateKey: string,
                value: unknown,
                _overrides?: unknown,
                target?: ConfigurationTarget
            ): Promise<void> {
                updates.push({ key: updateKey, value, target });
                if (updates.length === 2) {
                    void completed.complete();
                }
                return Promise.resolve();
            }
        })();
        const workspaceService = new (class extends mock<IWorkspaceContextService>() {
            override readonly onDidChangeWorkspaceFolders = Event.None;
            override getWorkbenchState(): WorkbenchState {
                return WorkbenchState.EMPTY;
            }
            override getWorkspace() {
                return testIWorkspace({ id: 'test', folders: [] });
            }
        })();

        disposables.add(new ConfigurationMigrationWorkbenchContribution(configurationService, workspaceService));
        await completed.p;

        assert.deepStrictEqual(updates, [
            { key, value: undefined, target: ConfigurationTarget.USER_REMOTE },
            { key: `${key}.new`, value: 'remote', target: ConfigurationTarget.USER_REMOTE }
        ]);
    });

    test('allows migrations to check a different configuration target', async () => {
        const legacyKey = 'configurationMigration.test.profileLegacy';
        const newKey = 'configurationMigration.test.applicationDestination';
        Registry.as<IConfigurationMigrationRegistry>(Extensions.ConfigurationMigration).registerConfigurationMigrations(
            [
                {
                    key: legacyKey,
                    migrateFn: (value, accessor): ConfigurationKeyValuePairs => {
                        const result: ConfigurationKeyValuePairs = [[legacyKey, { value: undefined }]];
                        if (accessor(newKey, ConfigurationTarget.APPLICATION) === undefined) {
                            result.push([newKey, { value }]);
                        }
                        return result;
                    }
                }
            ]
        );

        const updates: { key: string; value: unknown; target: ConfigurationTarget | undefined }[] = [];
        const completed = new DeferredPromise<void>();
        const configurationService = new (class extends TestConfigurationService {
            override inspect<T>(inspectKey: string): IConfigurationValue<T> {
                if (inspectKey === legacyKey) {
                    return { user: { value: 'sidebar' as T } };
                }
                if (inspectKey === newKey) {
                    return { application: { value: true as T } };
                }
                return {};
            }

            override updateValue(
                key: string,
                value: unknown,
                _overrides?: unknown,
                target?: ConfigurationTarget
            ): Promise<void> {
                updates.push({ key, value, target });
                void completed.complete();
                return Promise.resolve();
            }
        })();
        const workspaceService = new (class extends mock<IWorkspaceContextService>() {
            override readonly onDidChangeWorkspaceFolders = Event.None;
            override getWorkbenchState(): WorkbenchState {
                return WorkbenchState.EMPTY;
            }
            override getWorkspace() {
                return testIWorkspace({ id: 'test', folders: [] });
            }
        })();

        disposables.add(new ConfigurationMigrationWorkbenchContribution(configurationService, workspaceService));
        await completed.p;

        assert.deepStrictEqual(updates, [{ key: legacyKey, value: undefined, target: ConfigurationTarget.USER }]);
    });
});
