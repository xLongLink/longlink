/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { ILogService, NullLogService } from '@vswork/platform/log/common/log.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { ISecretStorageService } from '@vswork/platform/secrets/common/secrets.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { NullTelemetryService } from '@vswork/platform/telemetry/common/telemetryUtils.js';
import { TestDialogService } from '@vswork/platform/tests/dialogs/common/testDialogService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { TestNotificationService } from '@vswork/platform/tests/notification/common/testNotificationService.js';
import { TestSecretStorageService } from '@vswork/platform/tests/secrets/common/testSecretStorageService.js';

import { MainThreadAuthentication } from '../../../../../src/vs/workbench/api/browser/mainThreadAuthentication.js';
import { ExtHostAuthenticationShape, ExtHostContext, MainContext } from '../../../../../src/vs/workbench/api/common/extHost.protocol.js';
import { IActivityService } from '../../../../../src/vs/workbench/services/activity/common/activity.js';
import {
    AuthenticationAccessService,
    IAuthenticationAccessService
} from '../../../../../src/vs/workbench/services/authentication/browser/authenticationAccessService.js';
import { AuthenticationExtensionsService } from '../../../../../src/vs/workbench/services/authentication/browser/authenticationExtensionsService.js';
import { AuthenticationService } from '../../../../../src/vs/workbench/services/authentication/browser/authenticationService.js';
import {
    IAccountUsage,
    IAuthenticationUsageService
} from '../../../../../src/vs/workbench/services/authentication/browser/authenticationUsageService.js';
import { DynamicAuthenticationProviderStorageService } from '../../../../../src/vs/workbench/services/authentication/browser/dynamicAuthenticationProviderStorageService.js';
import {
    IAuthenticationExtensionsService,
    IAuthenticationService
} from '../../../../../src/vs/workbench/services/authentication/common/authentication.js';
import { IDynamicAuthenticationProviderStorageService } from '../../../../../src/vs/workbench/services/authentication/common/dynamicAuthenticationProviderStorage.js';
import { IBrowserWorkbenchEnvironmentService } from '../../../../../src/vs/workbench/services/environment/browser/environmentService.js';
import { IExtensionService } from '../../../../../src/vs/workbench/services/extensions/common/extensions.js';
import { IHostService } from '../../../../../src/vs/workbench/services/host/browser/host.js';
import { IRemoteAgentService } from '../../../../../src/vs/workbench/services/remote/common/remoteAgentService.js';
import {
    IUserActivityService,
    UserActivityService
} from '../../../../../src/vs/workbench/services/userActivity/common/userActivityService.js';
import {
    TestEnvironmentService,
    TestHostService,
    TestQuickInputService,
    TestRemoteAgentService
} from '../../browser/workbenchTestServices.js';
import {
    TestActivityService,
    TestExtensionService,
    TestProductService,
    TestStorageService
} from '../../common/workbenchTestServices.js';
import { TestRPCProtocol } from '../common/testRPCProtocol.js';

class TestAuthUsageService implements IAuthenticationUsageService {
    _serviceBrand: undefined;
    initializeExtensionUsageCache(): Promise<void> {
        return Promise.resolve();
    }
    extensionUsesAuth(_extensionId: string): Promise<boolean> {
        return Promise.resolve(false);
    }
    readAccountUsages(_providerId: string, _accountName: string): IAccountUsage[] {
        return [];
    }
    removeAccountUsage(_providerId: string, _accountName: string): void {}
    addAccountUsage(
        _providerId: string,
        _accountName: string,
        _scopes: ReadonlyArray<string>,
        _extensionId: string,
        _extensionName: string
    ): void {}
}

suite('MainThreadAuthentication', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    let mainThreadAuthentication: MainThreadAuthentication;
    let instantiationService: TestInstantiationService;
    let rpcProtocol: TestRPCProtocol;

    setup(() => {
        // services
        const services = new ServiceCollection();
        services.set(ILogService, new SyncDescriptor(NullLogService));
        services.set(IDialogService, new SyncDescriptor(TestDialogService, [{ confirmed: true }]));
        services.set(IStorageService, new SyncDescriptor(TestStorageService));
        services.set(ISecretStorageService, new SyncDescriptor(TestSecretStorageService));
        services.set(
            IDynamicAuthenticationProviderStorageService,
            new SyncDescriptor(DynamicAuthenticationProviderStorageService)
        );
        services.set(IQuickInputService, new SyncDescriptor(TestQuickInputService));
        services.set(IExtensionService, new SyncDescriptor(TestExtensionService));
        services.set(IActivityService, new SyncDescriptor(TestActivityService));
        services.set(IRemoteAgentService, new SyncDescriptor(TestRemoteAgentService));
        services.set(INotificationService, new SyncDescriptor(TestNotificationService));
        services.set(IHostService, new SyncDescriptor(TestHostService));
        services.set(IUserActivityService, new SyncDescriptor(UserActivityService));
        services.set(IAuthenticationAccessService, new SyncDescriptor(AuthenticationAccessService));
        services.set(IAuthenticationService, new SyncDescriptor(AuthenticationService));
        services.set(IAuthenticationUsageService, new SyncDescriptor(TestAuthUsageService));
        services.set(IAuthenticationExtensionsService, new SyncDescriptor(AuthenticationExtensionsService));
        instantiationService = disposables.add(new TestInstantiationService(services, undefined, undefined, true));

        // stubs
        instantiationService.stub(IOpenerService, {} as Partial<IOpenerService>);
        instantiationService.stub(ITelemetryService, NullTelemetryService);
        instantiationService.stub(IBrowserWorkbenchEnvironmentService, TestEnvironmentService);
        instantiationService.stub(IProductService, TestProductService);

        rpcProtocol = disposables.add(new TestRPCProtocol());
        mainThreadAuthentication = disposables.add(
            instantiationService.createInstance(MainThreadAuthentication, rpcProtocol)
        );
        rpcProtocol.set(MainContext.MainThreadAuthentication, mainThreadAuthentication);
    });

    test('provider registration completes without errors', async () => {
        // Test basic registration - this should complete without throwing
        await mainThreadAuthentication.$registerAuthenticationProvider({
            id: 'test-provider',
            label: 'Test Provider',
            supportsMultipleAccounts: false
        });

        // Test unregistration - this should also complete without throwing
        await mainThreadAuthentication.$unregisterAuthenticationProvider('test-provider');

        // Success if we reach here without timeout
        assert.ok(true, 'Registration and unregistration completed successfully');
    });

    test('uses an explicit dynamic provider ID for registration and persisted tokens', async () => {
        const authorizationServer = URI.parse('https://auth.example.com');
        const resource = { resource: 'https://resource.example.com/mcp' };
        const providerId = 'https://auth.example.com/ https://resource.example.com/mcp client:configured-client';
        const tokens = [{ access_token: 'stored-token', token_type: 'Bearer', created_at: 0 }];
        const registrations: Parameters<ExtHostAuthenticationShape['$registerDynamicAuthProvider']>[] = [];
        rpcProtocol.set(
            ExtHostContext.ExtHostAuthentication,
            upcastPartial<ExtHostAuthenticationShape>({
                $registerDynamicAuthProvider: async (...args) => {
                    registrations.push(args);
                    const id = args[6] ?? 'unexpected-legacy-id';
                    await mainThreadAuthentication.$registerAuthenticationProvider({
                        id,
                        label: 'Test',
                        supportsMultipleAccounts: false
                    });
                    return id;
                },
                $onDidChangeDynamicAuthProviderTokens: async () => {}
            })
        );
        const storage = instantiationService.get(IDynamicAuthenticationProviderStorageService);
        await storage.storeClientRegistration(
            providerId,
            authorizationServer.toString(true),
            'configured-client',
            'configured-secret'
        );
        await storage.setSessionsForDynamicAuthProvider(providerId, 'configured-client', tokens);
        const metadata = { issuer: authorizationServer.toString(true), response_types_supported: ['code'] };

        const provider = await instantiationService
            .get(IAuthenticationService)
            .createDynamicAuthenticationProvider(
                authorizationServer,
                metadata,
                resource,
                undefined,
                undefined,
                providerId
            );
        await mainThreadAuthentication.$unregisterAuthenticationProvider(providerId);
        await rpcProtocol.sync();

        assert.deepStrictEqual(
            { providerId: provider?.id, registrations },
            {
                providerId,
                registrations: [
                    [
                        authorizationServer.toJSON(),
                        metadata,
                        resource,
                        'configured-client',
                        'configured-secret',
                        tokens,
                        providerId
                    ]
                ]
            }
        );
    });

    test('event suppression during explicit unregistration', async () => {
        let unregisterEventFired: boolean;
        let eventProviderId: string | undefined;

        // Mock the ext host to capture unregister events
        const mockExtHost = {
            $onDidUnregisterAuthenticationProvider: (id: string) => {
                unregisterEventFired = true;
                eventProviderId = id;
                return Promise.resolve();
            },
            $getSessions: () => Promise.resolve([]),
            $createSession: () =>
                Promise.resolve({
                    id: 'test',
                    account: { id: 'test', label: 'Test' },
                    scopes: [],
                    accessToken: 'test'
                }),
            $removeSession: () => Promise.resolve(),
            $onDidChangeAuthenticationSessions: () => Promise.resolve(),
            $registerDynamicAuthProvider: () => Promise.resolve('test'),
            $registerXaaAuthProvider: () => Promise.resolve('test'),
            $onDidChangeDynamicAuthProviderTokens: () => Promise.resolve(),
            $getSessionsFromChallenges: () => Promise.resolve([]),
            $createSessionFromChallenges: () =>
                Promise.resolve({ id: 'test', account: { id: 'test', label: 'Test' }, scopes: [], accessToken: 'test' })
        };
        rpcProtocol.set(ExtHostContext.ExtHostAuthentication, mockExtHost);

        // Register a provider
        await mainThreadAuthentication.$registerAuthenticationProvider({
            id: 'test-suppress',
            label: 'Test Suppress',
            supportsMultipleAccounts: false
        });

        // Reset the flag
        unregisterEventFired = false;
        eventProviderId = undefined;

        // Unregister the provider - this should NOT fire the event due to suppression
        await mainThreadAuthentication.$unregisterAuthenticationProvider('test-suppress');

        // Verify the event was suppressed
        assert.strictEqual(
            unregisterEventFired,
            false,
            'Unregister event should be suppressed during explicit unregistration'
        );
        assert.strictEqual(eventProviderId, undefined, 'No provider ID should be captured from suppressed event');
    });

    test('concurrent provider registrations complete without errors', async () => {
        // Register multiple providers simultaneously
        const registrationPromises = [
            mainThreadAuthentication.$registerAuthenticationProvider({
                id: 'concurrent-1',
                label: 'Concurrent 1',
                supportsMultipleAccounts: false
            }),
            mainThreadAuthentication.$registerAuthenticationProvider({
                id: 'concurrent-2',
                label: 'Concurrent 2',
                supportsMultipleAccounts: false
            }),
            mainThreadAuthentication.$registerAuthenticationProvider({
                id: 'concurrent-3',
                label: 'Concurrent 3',
                supportsMultipleAccounts: false
            })
        ];

        await Promise.all(registrationPromises);

        // Unregister all providers
        const unregistrationPromises = [
            mainThreadAuthentication.$unregisterAuthenticationProvider('concurrent-1'),
            mainThreadAuthentication.$unregisterAuthenticationProvider('concurrent-2'),
            mainThreadAuthentication.$unregisterAuthenticationProvider('concurrent-3')
        ];

        await Promise.all(unregistrationPromises);

        // Success if we reach here without timeout
        assert.ok(true, 'Concurrent registrations and unregistrations completed successfully');
    });

    test('never lets an extension send workbench-only session options to a provider', async () => {
        const received: unknown[] = [];
        rpcProtocol.set(
            ExtHostContext.ExtHostAuthentication,
            upcastPartial<ExtHostAuthenticationShape>({
                $getSessions: (_id, _scopes, options) => {
                    received.push(options);
                    return Promise.resolve([]);
                }
            })
        );
        await mainThreadAuthentication.$registerAuthenticationProvider({
            id: 'test-reserved',
            label: 'Test Reserved',
            supportsMultipleAccounts: false
        });

        await mainThreadAuthentication.$getSession('test-reserved', ['scope'], 'publisher.extension', 'Extension', {
            silent: true,
            clientId: 'client',
            _workbenchIncludeUnapprovedAccounts: true,
            _workbenchEntraExchangeProbe: { subjectTokens: ['token'] }
        });
        await mainThreadAuthentication.$unregisterAuthenticationProvider('test-reserved');

        // Undefined options do not survive the trip to the extension host.
        assert.deepStrictEqual(received, [{ clientId: 'client', silent: true }]);
    });
});
