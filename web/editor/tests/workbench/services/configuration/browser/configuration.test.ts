/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Event } from '@vswork/core/common/event.js';
import { joinPath } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { Extensions, IConfigurationRegistry } from '@vswork/platform/configuration/common/configurationRegistry.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { restoreConfigurationRegistryAfterSuite } from '@vswork/platform/tests/configuration/common/configurationRegistryTestUtils.js';

import { DefaultConfiguration } from '../../../../../../src/vs/workbench/services/configuration/browser/configuration.js';
import { ConfigurationKey, IConfigurationCache } from '../../../../../../src/vs/workbench/services/configuration/common/configuration.js';
import { BrowserWorkbenchEnvironmentService } from '../../../../../../src/vs/workbench/services/environment/browser/environmentService.js';
import { TestEnvironmentService } from '../../../browser/workbenchTestServices.js';
import { TestProductService } from '../../../common/workbenchTestServices.js';

class ConfigurationCache implements IConfigurationCache {
    private readonly cache = new Map<string, string>();
    needsCaching(_resource: URI): boolean {
        return false;
    }
    read({ type, key }: ConfigurationKey): Promise<string> {
        return Promise.resolve(this.cache.get(`${type}:${key}`) || '');
    }
    write({ type, key }: ConfigurationKey, content: string): Promise<void> {
        this.cache.set(`${type}:${key}`, content);
        return Promise.resolve();
    }
    remove({ type, key }: ConfigurationKey): Promise<void> {
        this.cache.delete(`${type}:${key}`);
        return Promise.resolve();
    }
}

suite('DefaultConfiguration', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();
    const configurationRegistry = Registry.as<IConfigurationRegistry>(Extensions.Configuration);
    const emptyConfigurationRegistry = restoreConfigurationRegistryAfterSuite();
    const cacheKey: ConfigurationKey = { type: 'defaults', key: 'default-configurationDefaultsOverrides' };
    let configurationCache: ConfigurationCache;

    setup(() => {
        configurationCache = new ConfigurationCache();
        configurationRegistry.registerConfiguration({
            id: 'test.configurationDefaultsOverride',
            type: 'object',
            properties: { 'test.configurationDefaultsOverride': { type: 'string', default: 'defaultValue' } }
        });
    });

    teardown(() => emptyConfigurationRegistry());

    test('configuration default overrides are read from environment', async () => {
        const environmentService = new BrowserWorkbenchEnvironmentService(
            '',
            joinPath(URI.file('tests').with({ scheme: 'vscode-tests' }), 'logs'),
            { configurationDefaults: { 'test.configurationDefaultsOverride': 'envOverrideValue' } },
            TestProductService
        );
        const testObject = disposables.add(
            new DefaultConfiguration('default', configurationCache, environmentService, new NullLogService())
        );
        await testObject.initialize();
        assert.deepStrictEqual(
            testObject.configurationModel.getValue('test.configurationDefaultsOverride'),
            'envOverrideValue'
        );
    });

    test('configuration default overrides are read from cache', async () => {
        localStorage.setItem(DefaultConfiguration.DEFAULT_OVERRIDES_CACHE_EXISTS_KEY, 'yes');
        await configurationCache.write(
            cacheKey,
            JSON.stringify({ 'test.configurationDefaultsOverride': 'overrideValue' })
        );
        const testObject = disposables.add(
            new DefaultConfiguration('default', configurationCache, TestEnvironmentService, new NullLogService())
        );

        const actual = await testObject.initialize();

        assert.deepStrictEqual(actual.getValue('test.configurationDefaultsOverride'), 'overrideValue');
        assert.deepStrictEqual(
            testObject.configurationModel.getValue('test.configurationDefaultsOverride'),
            'overrideValue'
        );
    });

    test('configuration default overrides are not read from cache when model is read before initialize', async () => {
        localStorage.setItem(DefaultConfiguration.DEFAULT_OVERRIDES_CACHE_EXISTS_KEY, 'yes');
        await configurationCache.write(
            cacheKey,
            JSON.stringify({ 'test.configurationDefaultsOverride': 'overrideValue' })
        );
        const testObject = disposables.add(
            new DefaultConfiguration('default', configurationCache, TestEnvironmentService, new NullLogService())
        );
        assert.deepStrictEqual(testObject.configurationModel.getValue('test.configurationDefaultsOverride'), undefined);
    });

    test('configuration default overrides read from cache override environment', async () => {
        const environmentService = new BrowserWorkbenchEnvironmentService(
            '',
            joinPath(URI.file('tests').with({ scheme: 'vscode-tests' }), 'logs'),
            { configurationDefaults: { 'test.configurationDefaultsOverride': 'envOverrideValue' } },
            TestProductService
        );
        localStorage.setItem(DefaultConfiguration.DEFAULT_OVERRIDES_CACHE_EXISTS_KEY, 'yes');
        await configurationCache.write(
            cacheKey,
            JSON.stringify({ 'test.configurationDefaultsOverride': 'overrideValue' })
        );
        const testObject = disposables.add(
            new DefaultConfiguration('default', configurationCache, environmentService, new NullLogService())
        );

        const actual = await testObject.initialize();

        assert.deepStrictEqual(actual.getValue('test.configurationDefaultsOverride'), 'overrideValue');
    });

    test('configuration default overrides are read from cache when default configuration changed', async () => {
        localStorage.setItem(DefaultConfiguration.DEFAULT_OVERRIDES_CACHE_EXISTS_KEY, 'yes');
        await configurationCache.write(
            cacheKey,
            JSON.stringify({ 'test.configurationDefaultsOverride': 'overrideValue' })
        );
        const testObject = disposables.add(
            new DefaultConfiguration('default', configurationCache, TestEnvironmentService, new NullLogService())
        );
        await testObject.initialize();

        const promise = Event.toPromise(testObject.onDidChangeConfiguration);
        configurationRegistry.registerConfiguration({
            id: 'test.configurationDefaultsOverride',
            type: 'object',
            properties: { 'test.configurationDefaultsOverride1': { type: 'string', default: 'defaultValue' } }
        });

        const { defaults: actual } = await promise;
        assert.deepStrictEqual(actual.getValue('test.configurationDefaultsOverride'), 'overrideValue');
    });

    test('configuration default overrides are not read from cache after reload', async () => {
        localStorage.setItem(DefaultConfiguration.DEFAULT_OVERRIDES_CACHE_EXISTS_KEY, 'yes');
        await configurationCache.write(
            cacheKey,
            JSON.stringify({ 'test.configurationDefaultsOverride': 'overrideValue' })
        );
        const testObject = disposables.add(
            new DefaultConfiguration('default', configurationCache, TestEnvironmentService, new NullLogService())
        );

        await testObject.initialize();
        const actual = testObject.reload();

        assert.deepStrictEqual(actual.getValue('test.configurationDefaultsOverride'), 'defaultValue');
    });

    test('cache is reset after reload', async () => {
        localStorage.setItem(DefaultConfiguration.DEFAULT_OVERRIDES_CACHE_EXISTS_KEY, 'yes');
        await configurationCache.write(
            cacheKey,
            JSON.stringify({ 'test.configurationDefaultsOverride': 'overrideValue' })
        );
        const testObject = disposables.add(
            new DefaultConfiguration('default', configurationCache, TestEnvironmentService, new NullLogService())
        );

        await testObject.initialize();
        testObject.reload();

        assert.deepStrictEqual(await configurationCache.read(cacheKey), '');
    });

    test('configuration default overrides are written in cache', async () => {
        const testObject = disposables.add(
            new DefaultConfiguration('default', configurationCache, TestEnvironmentService, new NullLogService())
        );
        await testObject.initialize();
        testObject.reload();
        const promise = Event.toPromise(testObject.onDidChangeConfiguration);
        configurationRegistry.registerDefaultConfigurations([
            { overrides: { 'test.configurationDefaultsOverride': 'newoverrideValue' } }
        ]);
        await promise;

        const actual: unknown = JSON.parse(await configurationCache.read(cacheKey));
        assert.deepStrictEqual(actual, { 'test.configurationDefaultsOverride': 'newoverrideValue' });
    });

    test('configuration default overrides are removed from cache if there are no overrides', async () => {
        const testObject = disposables.add(
            new DefaultConfiguration('default', configurationCache, TestEnvironmentService, new NullLogService())
        );
        await testObject.initialize();
        const promise = Event.toPromise(testObject.onDidChangeConfiguration);
        configurationRegistry.registerConfiguration({
            id: 'test.configurationDefaultsOverride',
            type: 'object',
            properties: { 'test.configurationDefaultsOverride1': { type: 'string', default: 'defaultValue' } }
        });
        await promise;

        assert.deepStrictEqual(await configurationCache.read(cacheKey), '');
    });
});
