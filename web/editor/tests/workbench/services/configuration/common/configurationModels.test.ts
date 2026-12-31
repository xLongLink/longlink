/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'assert';

import { ResourceMap } from '@vswork/core/common/map.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import {
    ConfigurationModel,
    ConfigurationModelParser,
    ConfigurationParseOptions
} from '@vswork/platform/configuration/common/configurationModels.js';
import {
    ConfigurationScope,
    Extensions as ConfigurationExtensions,
    IConfigurationRegistry
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { Workspace } from '@vswork/platform/tests/workspace/common/testWorkspace.js';
import { WorkspaceFolder } from '@vswork/platform/workspace/common/workspace.js';

import {
    Configuration,
    StandaloneConfigurationModelParser
} from '../../../../../../src/vs/workbench/services/configuration/common/configurationModels.js';

suite('FolderSettingsModelParser', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    suiteSetup(() => {
        const configurationRegistry = Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration);
        configurationRegistry.registerConfiguration({
            id: 'FolderSettingsModelParser_1',
            type: 'object',
            properties: {
                'FolderSettingsModelParser.window': { type: 'string', default: 'isSet' },
                'FolderSettingsModelParser.resource': {
                    type: 'string',
                    default: 'isSet',
                    scope: ConfigurationScope.RESOURCE
                },
                'FolderSettingsModelParser.resourceLanguage': {
                    type: 'string',
                    default: 'isSet',
                    scope: ConfigurationScope.LANGUAGE_OVERRIDABLE
                },
                'FolderSettingsModelParser.application': {
                    type: 'string',
                    default: 'isSet',
                    scope: ConfigurationScope.APPLICATION
                },
                'FolderSettingsModelParser.machine': {
                    type: 'string',
                    default: 'isSet',
                    scope: ConfigurationScope.MACHINE
                }
            }
        });
    });

    test('parse all folder settings', () => {
        const testObject = new ConfigurationModelParser('settings', new NullLogService());

        testObject.parse(
            JSON.stringify({
                'FolderSettingsModelParser.window': 'window',
                'FolderSettingsModelParser.resource': 'resource',
                'FolderSettingsModelParser.application': 'application',
                'FolderSettingsModelParser.machine': 'executable'
            }),
            { scopes: [ConfigurationScope.RESOURCE, ConfigurationScope.WINDOW] }
        );

        const expected = {
            __proto__: null,
            FolderSettingsModelParser: { __proto__: null, window: 'window', resource: 'resource' }
        };
        assert.deepStrictEqual(testObject.configurationModel.contents, expected);
    });

    test('parse resource folder settings', () => {
        const testObject = new ConfigurationModelParser('settings', new NullLogService());

        testObject.parse(
            JSON.stringify({
                'FolderSettingsModelParser.window': 'window',
                'FolderSettingsModelParser.resource': 'resource',
                'FolderSettingsModelParser.application': 'application',
                'FolderSettingsModelParser.machine': 'executable'
            }),
            { scopes: [ConfigurationScope.RESOURCE] }
        );

        const expected = { __proto__: null, FolderSettingsModelParser: { __proto__: null, resource: 'resource' } };
        assert.deepStrictEqual(testObject.configurationModel.contents, expected);
    });

    test('parse resource and resource language settings', () => {
        const testObject = new ConfigurationModelParser('settings', new NullLogService());

        testObject.parse(
            JSON.stringify({
                '[json]': {
                    'FolderSettingsModelParser.window': 'window',
                    'FolderSettingsModelParser.resource': 'resource',
                    'FolderSettingsModelParser.resourceLanguage': 'resourceLanguage',
                    'FolderSettingsModelParser.application': 'application',
                    'FolderSettingsModelParser.machine': 'executable'
                }
            }),
            { scopes: [ConfigurationScope.RESOURCE, ConfigurationScope.LANGUAGE_OVERRIDABLE] }
        );

        const expected = {
            __proto__: null,
            FolderSettingsModelParser: { __proto__: null, resource: 'resource', resourceLanguage: 'resourceLanguage' }
        };
        assert.deepStrictEqual(testObject.configurationModel.overrides, [
            {
                contents: expected,
                identifiers: ['json'],
                keys: ['FolderSettingsModelParser.resource', 'FolderSettingsModelParser.resourceLanguage']
            }
        ]);
    });

    test('reparse folder settings excludes application and machine setting', () => {
        const parseOptions: ConfigurationParseOptions = {
            scopes: [ConfigurationScope.RESOURCE, ConfigurationScope.WINDOW]
        };
        const testObject = new ConfigurationModelParser('settings', new NullLogService());

        testObject.parse(
            JSON.stringify({
                'FolderSettingsModelParser.resource': 'resource',
                'FolderSettingsModelParser.anotherApplicationSetting': 'executable'
            }),
            parseOptions
        );

        const expected = {
            __proto__: null,
            FolderSettingsModelParser: {
                __proto__: null,
                resource: 'resource',
                anotherApplicationSetting: 'executable'
            }
        };
        assert.deepStrictEqual(testObject.configurationModel.contents, expected);

        const configurationRegistry = Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration);
        configurationRegistry.registerConfiguration({
            id: 'FolderSettingsModelParser_2',
            type: 'object',
            properties: {
                'FolderSettingsModelParser.anotherApplicationSetting': {
                    type: 'string',
                    default: 'isSet',
                    scope: ConfigurationScope.APPLICATION
                },
                'FolderSettingsModelParser.anotherMachineSetting': {
                    type: 'string',
                    default: 'isSet',
                    scope: ConfigurationScope.MACHINE
                }
            }
        });

        testObject.reparse(parseOptions);

        assert.deepStrictEqual(testObject.configurationModel.contents, {
            __proto__: null,
            FolderSettingsModelParser: { __proto__: null, resource: 'resource' }
        });
    });
});

suite('StandaloneConfigurationModelParser', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('parse tasks stand alone configuration model', () => {
        const testObject = new StandaloneConfigurationModelParser('tasks', 'tasks', new NullLogService());

        testObject.parse(JSON.stringify({ version: '1.1.1', tasks: [] }));

        const expected = { __proto__: null, tasks: { __proto__: null, version: '1.1.1', tasks: [] } };
        assert.deepStrictEqual(testObject.configurationModel.contents, expected);
    });

    test('merging stand alone configuration with __proto__ path does not pollute Object.prototype', () => {
        const settings = new ConfigurationModelParser('settings', new NullLogService());
        settings.parse(JSON.stringify({ 'mcp.container': true }));
        const standalone = new StandaloneConfigurationModelParser('mcp', 'mcp', new NullLogService());
        standalone.parse(
            JSON.stringify({ '__proto__.pollutedByStandaloneMerge': 'polluted', servers: { a: { command: 'b' } } })
        );

        try {
            const merged = settings.configurationModel.merge(standalone.configurationModel);

            assert.deepStrictEqual(
                {
                    pollutedPrototype: (Object.prototype as Record<string, unknown>).pollutedByStandaloneMerge,
                    pollutedObject: ({} as Record<string, unknown>).pollutedByStandaloneMerge,
                    mergedPrototype: Object.getPrototypeOf(merged.getValue('mcp')) as unknown,
                    servers: merged.getValue('mcp.servers'),
                    container: merged.getValue('mcp.container')
                },
                {
                    pollutedPrototype: undefined,
                    pollutedObject: undefined,
                    mergedPrototype: Object.prototype,
                    servers: { a: { command: 'b' } },
                    container: true
                }
            );
        } finally {
            delete (Object.prototype as Record<string, unknown>).pollutedByStandaloneMerge;
        }
    });
});

suite('Workspace Configuration', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    const defaultConfigurationModel = toConfigurationModel({
        'editor.lineNumbers': 'on',
        'editor.fontSize': 12,
        'window.zoomLevel': 1,
        '[markdown]': { 'editor.wordWrap': 'off' },
        'window.title': 'custom',
        'workbench.enableTabs': false,
        'editor.insertSpaces': true
    });

    test('Test compare same configurations', () => {
        const workspace = new Workspace('a', [
            new WorkspaceFolder({ index: 0, name: 'a', uri: URI.file('folder1') }),
            new WorkspaceFolder({ index: 1, name: 'b', uri: URI.file('folder2') }),
            new WorkspaceFolder({ index: 2, name: 'c', uri: URI.file('folder3') })
        ]);
        const configuration1 = new Configuration(
            ConfigurationModel.createEmptyModel(new NullLogService()),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            new ResourceMap<ConfigurationModel>(),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            new ResourceMap<ConfigurationModel>(),
            workspace,
            new NullLogService()
        );
        configuration1.updateDefaultConfiguration(defaultConfigurationModel);
        configuration1.updateLocalUserConfiguration(
            toConfigurationModel({ 'window.title': 'native', '[typescript]': { 'editor.insertSpaces': false } })
        );
        configuration1.updateWorkspaceConfiguration(toConfigurationModel({ 'editor.lineNumbers': 'on' }));
        configuration1.updateFolderConfiguration(URI.file('folder1'), toConfigurationModel({ 'editor.fontSize': 14 }));
        configuration1.updateFolderConfiguration(
            URI.file('folder2'),
            toConfigurationModel({ 'editor.wordWrap': 'on' })
        );

        const configuration2 = new Configuration(
            ConfigurationModel.createEmptyModel(new NullLogService()),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            new ResourceMap<ConfigurationModel>(),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            new ResourceMap<ConfigurationModel>(),
            workspace,
            new NullLogService()
        );
        configuration2.updateDefaultConfiguration(defaultConfigurationModel);
        configuration2.updateLocalUserConfiguration(
            toConfigurationModel({ 'window.title': 'native', '[typescript]': { 'editor.insertSpaces': false } })
        );
        configuration2.updateWorkspaceConfiguration(toConfigurationModel({ 'editor.lineNumbers': 'on' }));
        configuration2.updateFolderConfiguration(URI.file('folder1'), toConfigurationModel({ 'editor.fontSize': 14 }));
        configuration2.updateFolderConfiguration(
            URI.file('folder2'),
            toConfigurationModel({ 'editor.wordWrap': 'on' })
        );

        const actual = configuration2.compare(configuration1);

        assert.deepStrictEqual(actual, { keys: [], overrides: [] });
    });

    test('Test compare different configurations', () => {
        const workspace = new Workspace('a', [
            new WorkspaceFolder({ index: 0, name: 'a', uri: URI.file('folder1') }),
            new WorkspaceFolder({ index: 1, name: 'b', uri: URI.file('folder2') }),
            new WorkspaceFolder({ index: 2, name: 'c', uri: URI.file('folder3') })
        ]);
        const configuration1 = new Configuration(
            ConfigurationModel.createEmptyModel(new NullLogService()),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            new ResourceMap<ConfigurationModel>(),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            new ResourceMap<ConfigurationModel>(),
            workspace,
            new NullLogService()
        );
        configuration1.updateDefaultConfiguration(defaultConfigurationModel);
        configuration1.updateLocalUserConfiguration(
            toConfigurationModel({ 'window.title': 'native', '[typescript]': { 'editor.insertSpaces': false } })
        );
        configuration1.updateWorkspaceConfiguration(toConfigurationModel({ 'editor.lineNumbers': 'on' }));
        configuration1.updateFolderConfiguration(URI.file('folder1'), toConfigurationModel({ 'editor.fontSize': 14 }));
        configuration1.updateFolderConfiguration(
            URI.file('folder2'),
            toConfigurationModel({ 'editor.wordWrap': 'on' })
        );

        const configuration2 = new Configuration(
            ConfigurationModel.createEmptyModel(new NullLogService()),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            new ResourceMap<ConfigurationModel>(),
            ConfigurationModel.createEmptyModel(new NullLogService()),
            new ResourceMap<ConfigurationModel>(),
            workspace,
            new NullLogService()
        );
        configuration2.updateDefaultConfiguration(defaultConfigurationModel);
        configuration2.updateLocalUserConfiguration(
            toConfigurationModel({ 'workbench.enableTabs': true, '[typescript]': { 'editor.insertSpaces': true } })
        );
        configuration2.updateWorkspaceConfiguration(toConfigurationModel({ 'editor.fontSize': 11 }));
        configuration2.updateFolderConfiguration(
            URI.file('folder1'),
            toConfigurationModel({ 'editor.insertSpaces': true })
        );
        configuration2.updateFolderConfiguration(
            URI.file('folder2'),
            toConfigurationModel({ '[markdown]': { 'editor.wordWrap': 'on', 'editor.lineNumbers': 'relative' } })
        );

        const actual = configuration2.compare(configuration1);

        assert.deepStrictEqual(actual, {
            keys: [
                'editor.wordWrap',
                'editor.fontSize',
                '[markdown]',
                'window.title',
                'workbench.enableTabs',
                '[typescript]'
            ],
            overrides: [
                ['markdown', ['editor.lineNumbers', 'editor.wordWrap']],
                ['typescript', ['editor.insertSpaces']]
            ]
        });
    });
});

function toConfigurationModel(obj: Record<string, unknown>): ConfigurationModel {
    const parser = new ConfigurationModelParser('test', new NullLogService());
    parser.parse(JSON.stringify(obj));
    return parser.configurationModel;
}
