/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ConfigurationTarget, IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import {
    ConfigurationScope,
    Extensions,
    IConfigurationRegistry
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import { IEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { IWorkspaceContextService, WorkbenchState } from '@vswork/platform/workspace/common/workspace.js';
import * as sinon from 'sinon';

import { MainThreadConfiguration } from '../../../../../src/vs/workbench/api/browser/mainThreadConfiguration.js';
import { WorkspaceService } from '../../../../../src/vs/workbench/services/configuration/browser/configurationService.js';
import { SingleProxyRPCProtocol } from '../common/testRPCProtocol.js';

suite('MainThreadConfiguration', function () {
    ensureNoDisposablesAreLeakedInTestSuite();

    const proxy = { $initializeConfiguration: () => {} };
    let instantiationService: TestInstantiationService;
    let target: sinon.SinonSpy;

    suiteSetup(() => {
        Registry.as<IConfigurationRegistry>(Extensions.Configuration).registerConfiguration({
            id: 'extHostConfiguration',
            title: 'a',
            type: 'object',
            properties: {
                'extHostConfiguration.resource': {
                    description: 'extHostConfiguration.resource',
                    type: 'boolean',
                    default: true,
                    scope: ConfigurationScope.RESOURCE
                },
                'extHostConfiguration.window': {
                    description: 'extHostConfiguration.resource',
                    type: 'boolean',
                    default: true,
                    scope: ConfigurationScope.WINDOW
                }
            }
        });
    });

    setup(() => {
        target = sinon.spy();

        instantiationService = new TestInstantiationService();
        instantiationService.stub(IConfigurationService, WorkspaceService);
        instantiationService.stub(IConfigurationService, 'onDidUpdateConfiguration', sinon.mock());
        instantiationService.stub(IConfigurationService, 'onDidChangeConfiguration', sinon.mock());
        instantiationService.stub(IConfigurationService, 'updateValue', target);
        instantiationService.stub(IEnvironmentService, { isBuilt: false });
    });

    teardown(() => {
        instantiationService.dispose();
    });

    test('update resource configuration without configuration target defaults to workspace in multi root workspace when no resource is provided', async function () {
        instantiationService.stub(IWorkspaceContextService, <IWorkspaceContextService>{
            getWorkbenchState: () => WorkbenchState.WORKSPACE
        });
        const testObject: MainThreadConfiguration = instantiationService.createInstance(
            MainThreadConfiguration,
            SingleProxyRPCProtocol(proxy)
        );

        await testObject.$updateConfigurationOption(
            null,
            'extHostConfiguration.resource',
            'value',
            undefined,
            undefined
        );

        assert.strictEqual(ConfigurationTarget.WORKSPACE, target.args[0][3]);
    });

    test('update resource configuration without configuration target defaults to workspace in folder workspace when resource is provider', async function () {
        instantiationService.stub(IWorkspaceContextService, <IWorkspaceContextService>{
            getWorkbenchState: () => WorkbenchState.FOLDER
        });
        const testObject: MainThreadConfiguration = instantiationService.createInstance(
            MainThreadConfiguration,
            SingleProxyRPCProtocol(proxy)
        );

        await testObject.$updateConfigurationOption(
            null,
            'extHostConfiguration.resource',
            'value',
            { resource: URI.file('abc') },
            undefined
        );

        assert.strictEqual(ConfigurationTarget.WORKSPACE, target.args[0][3]);
    });

    test('update resource configuration without configuration target defaults to workspace in folder workspace when no resource is provider', async function () {
        instantiationService.stub(IWorkspaceContextService, <IWorkspaceContextService>{
            getWorkbenchState: () => WorkbenchState.FOLDER
        });
        const testObject: MainThreadConfiguration = instantiationService.createInstance(
            MainThreadConfiguration,
            SingleProxyRPCProtocol(proxy)
        );

        await testObject.$updateConfigurationOption(
            null,
            'extHostConfiguration.resource',
            'value',
            undefined,
            undefined
        );

        assert.strictEqual(ConfigurationTarget.WORKSPACE, target.args[0][3]);
    });

    test('update window configuration without configuration target defaults to workspace in multi root workspace when no resource is provided', async function () {
        instantiationService.stub(IWorkspaceContextService, <IWorkspaceContextService>{
            getWorkbenchState: () => WorkbenchState.WORKSPACE
        });
        const testObject: MainThreadConfiguration = instantiationService.createInstance(
            MainThreadConfiguration,
            SingleProxyRPCProtocol(proxy)
        );

        await testObject.$updateConfigurationOption(null, 'extHostConfiguration.window', 'value', undefined, undefined);

        assert.strictEqual(ConfigurationTarget.WORKSPACE, target.args[0][3]);
    });

    test('update window configuration without configuration target defaults to workspace in multi root workspace when resource is provided', async function () {
        instantiationService.stub(IWorkspaceContextService, <IWorkspaceContextService>{
            getWorkbenchState: () => WorkbenchState.WORKSPACE
        });
        const testObject: MainThreadConfiguration = instantiationService.createInstance(
            MainThreadConfiguration,
            SingleProxyRPCProtocol(proxy)
        );

        await testObject.$updateConfigurationOption(
            null,
            'extHostConfiguration.window',
            'value',
            { resource: URI.file('abc') },
            undefined
        );

        assert.strictEqual(ConfigurationTarget.WORKSPACE, target.args[0][3]);
    });

    test('update window configuration without configuration target defaults to workspace in folder workspace when resource is provider', async function () {
        instantiationService.stub(IWorkspaceContextService, <IWorkspaceContextService>{
            getWorkbenchState: () => WorkbenchState.FOLDER
        });
        const testObject: MainThreadConfiguration = instantiationService.createInstance(
            MainThreadConfiguration,
            SingleProxyRPCProtocol(proxy)
        );

        await testObject.$updateConfigurationOption(
            null,
            'extHostConfiguration.window',
            'value',
            { resource: URI.file('abc') },
            undefined
        );

        assert.strictEqual(ConfigurationTarget.WORKSPACE, target.args[0][3]);
    });

    test('update window configuration without configuration target defaults to workspace in folder workspace when no resource is provider', async function () {
        instantiationService.stub(IWorkspaceContextService, <IWorkspaceContextService>{
            getWorkbenchState: () => WorkbenchState.FOLDER
        });
        const testObject: MainThreadConfiguration = instantiationService.createInstance(
            MainThreadConfiguration,
            SingleProxyRPCProtocol(proxy)
        );

        await testObject.$updateConfigurationOption(null, 'extHostConfiguration.window', 'value', undefined, undefined);

        assert.strictEqual(ConfigurationTarget.WORKSPACE, target.args[0][3]);
    });

    test('update resource configuration without configuration target defaults to folder', async function () {
        instantiationService.stub(IWorkspaceContextService, <IWorkspaceContextService>{
            getWorkbenchState: () => WorkbenchState.WORKSPACE
        });
        const testObject: MainThreadConfiguration = instantiationService.createInstance(
            MainThreadConfiguration,
            SingleProxyRPCProtocol(proxy)
        );

        await testObject.$updateConfigurationOption(
            null,
            'extHostConfiguration.resource',
            'value',
            { resource: URI.file('abc') },
            undefined
        );

        assert.strictEqual(ConfigurationTarget.WORKSPACE_FOLDER, target.args[0][3]);
    });

    test('update configuration with user configuration target', async function () {
        instantiationService.stub(IWorkspaceContextService, <IWorkspaceContextService>{
            getWorkbenchState: () => WorkbenchState.FOLDER
        });
        const testObject: MainThreadConfiguration = instantiationService.createInstance(
            MainThreadConfiguration,
            SingleProxyRPCProtocol(proxy)
        );

        await testObject.$updateConfigurationOption(
            ConfigurationTarget.USER,
            'extHostConfiguration.window',
            'value',
            { resource: URI.file('abc') },
            undefined
        );

        assert.strictEqual(ConfigurationTarget.USER, target.args[0][3]);
    });

    test('update configuration with workspace configuration target', async function () {
        instantiationService.stub(IWorkspaceContextService, <IWorkspaceContextService>{
            getWorkbenchState: () => WorkbenchState.FOLDER
        });
        const testObject: MainThreadConfiguration = instantiationService.createInstance(
            MainThreadConfiguration,
            SingleProxyRPCProtocol(proxy)
        );

        await testObject.$updateConfigurationOption(
            ConfigurationTarget.WORKSPACE,
            'extHostConfiguration.window',
            'value',
            { resource: URI.file('abc') },
            undefined
        );

        assert.strictEqual(ConfigurationTarget.WORKSPACE, target.args[0][3]);
    });

    test('update configuration with folder configuration target', async function () {
        instantiationService.stub(IWorkspaceContextService, <IWorkspaceContextService>{
            getWorkbenchState: () => WorkbenchState.FOLDER
        });
        const testObject: MainThreadConfiguration = instantiationService.createInstance(
            MainThreadConfiguration,
            SingleProxyRPCProtocol(proxy)
        );

        await testObject.$updateConfigurationOption(
            ConfigurationTarget.WORKSPACE_FOLDER,
            'extHostConfiguration.window',
            'value',
            { resource: URI.file('abc') },
            undefined
        );

        assert.strictEqual(ConfigurationTarget.WORKSPACE_FOLDER, target.args[0][3]);
    });

    test('remove resource configuration without configuration target defaults to workspace in multi root workspace when no resource is provided', async function () {
        instantiationService.stub(IWorkspaceContextService, <IWorkspaceContextService>{
            getWorkbenchState: () => WorkbenchState.WORKSPACE
        });
        const testObject: MainThreadConfiguration = instantiationService.createInstance(
            MainThreadConfiguration,
            SingleProxyRPCProtocol(proxy)
        );

        await testObject.$removeConfigurationOption(null, 'extHostConfiguration.resource', undefined, undefined);

        assert.strictEqual(ConfigurationTarget.WORKSPACE, target.args[0][3]);
    });

    test('remove resource configuration without configuration target defaults to workspace in folder workspace when resource is provider', async function () {
        instantiationService.stub(IWorkspaceContextService, <IWorkspaceContextService>{
            getWorkbenchState: () => WorkbenchState.FOLDER
        });
        const testObject: MainThreadConfiguration = instantiationService.createInstance(
            MainThreadConfiguration,
            SingleProxyRPCProtocol(proxy)
        );

        await testObject.$removeConfigurationOption(
            null,
            'extHostConfiguration.resource',
            { resource: URI.file('abc') },
            undefined
        );

        assert.strictEqual(ConfigurationTarget.WORKSPACE, target.args[0][3]);
    });

    test('remove resource configuration without configuration target defaults to workspace in folder workspace when no resource is provider', async function () {
        instantiationService.stub(IWorkspaceContextService, <IWorkspaceContextService>{
            getWorkbenchState: () => WorkbenchState.FOLDER
        });
        const testObject: MainThreadConfiguration = instantiationService.createInstance(
            MainThreadConfiguration,
            SingleProxyRPCProtocol(proxy)
        );

        await testObject.$removeConfigurationOption(null, 'extHostConfiguration.resource', undefined, undefined);

        assert.strictEqual(ConfigurationTarget.WORKSPACE, target.args[0][3]);
    });

    test('remove window configuration without configuration target defaults to workspace in multi root workspace when no resource is provided', async function () {
        instantiationService.stub(IWorkspaceContextService, <IWorkspaceContextService>{
            getWorkbenchState: () => WorkbenchState.WORKSPACE
        });
        const testObject: MainThreadConfiguration = instantiationService.createInstance(
            MainThreadConfiguration,
            SingleProxyRPCProtocol(proxy)
        );

        await testObject.$removeConfigurationOption(null, 'extHostConfiguration.window', undefined, undefined);

        assert.strictEqual(ConfigurationTarget.WORKSPACE, target.args[0][3]);
    });

    test('remove window configuration without configuration target defaults to workspace in multi root workspace when resource is provided', async function () {
        instantiationService.stub(IWorkspaceContextService, <IWorkspaceContextService>{
            getWorkbenchState: () => WorkbenchState.WORKSPACE
        });
        const testObject: MainThreadConfiguration = instantiationService.createInstance(
            MainThreadConfiguration,
            SingleProxyRPCProtocol(proxy)
        );

        await testObject.$removeConfigurationOption(
            null,
            'extHostConfiguration.window',
            { resource: URI.file('abc') },
            undefined
        );

        assert.strictEqual(ConfigurationTarget.WORKSPACE, target.args[0][3]);
    });

    test('remove window configuration without configuration target defaults to workspace in folder workspace when resource is provider', async function () {
        instantiationService.stub(IWorkspaceContextService, <IWorkspaceContextService>{
            getWorkbenchState: () => WorkbenchState.FOLDER
        });
        const testObject: MainThreadConfiguration = instantiationService.createInstance(
            MainThreadConfiguration,
            SingleProxyRPCProtocol(proxy)
        );

        await testObject.$removeConfigurationOption(
            null,
            'extHostConfiguration.window',
            { resource: URI.file('abc') },
            undefined
        );

        assert.strictEqual(ConfigurationTarget.WORKSPACE, target.args[0][3]);
    });

    test('remove window configuration without configuration target defaults to workspace in folder workspace when no resource is provider', async function () {
        instantiationService.stub(IWorkspaceContextService, <IWorkspaceContextService>{
            getWorkbenchState: () => WorkbenchState.FOLDER
        });
        const testObject: MainThreadConfiguration = instantiationService.createInstance(
            MainThreadConfiguration,
            SingleProxyRPCProtocol(proxy)
        );

        await testObject.$removeConfigurationOption(null, 'extHostConfiguration.window', undefined, undefined);

        assert.strictEqual(ConfigurationTarget.WORKSPACE, target.args[0][3]);
    });

    test('remove configuration without configuration target defaults to folder', async function () {
        instantiationService.stub(IWorkspaceContextService, <IWorkspaceContextService>{
            getWorkbenchState: () => WorkbenchState.WORKSPACE
        });
        const testObject: MainThreadConfiguration = instantiationService.createInstance(
            MainThreadConfiguration,
            SingleProxyRPCProtocol(proxy)
        );

        await testObject.$removeConfigurationOption(
            null,
            'extHostConfiguration.resource',
            { resource: URI.file('abc') },
            undefined
        );

        assert.strictEqual(ConfigurationTarget.WORKSPACE_FOLDER, target.args[0][3]);
    });
});
