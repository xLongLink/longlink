/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { Emitter } from '@vswork/core/common/event.js';
import { Disposable, IDisposable } from '@vswork/core/common/lifecycle.js';

import { IAuthenticationAccessService } from '../../../../../../src/vs/workbench/services/authentication/browser/authenticationAccessService.js';
import {
    IAccountUsage,
    IAuthenticationUsageService
} from '../../../../../../src/vs/workbench/services/authentication/browser/authenticationUsageService.js';
import {
    AllowedExtension,
    AuthenticationProviderInformation,
    AuthenticationSession,
    AuthenticationSessionAccount,
    AuthenticationSessionsChangeEvent,
    IAuthenticationExtensionsService,
    IAuthenticationProvider,
    IAuthenticationService
} from '../../../../../../src/vs/workbench/services/authentication/common/authentication.js';

/**
 * Helper function to create a mock authentication provider
 */
export function createProvider(overrides: Partial<IAuthenticationProvider> = {}): IAuthenticationProvider {
    return {
        id: 'test-provider',
        label: 'Test Provider',
        supportsMultipleAccounts: true,
        createSession: () => Promise.resolve(createSession()),
        removeSession: () => Promise.resolve(),
        getSessions: () => Promise.resolve([]),
        onDidChangeSessions: new Emitter<AuthenticationSessionsChangeEvent>().event,
        ...overrides
    };
}

/**
 * Helper function to create a mock authentication session
 */
export function createSession(): AuthenticationSession {
    return {
        id: 'test-session',
        accessToken: 'test-token',
        account: { id: 'test-account', label: 'Test Account' },
        scopes: ['read', 'write'],
        idToken: undefined
    };
}

/**
 * Interface for tracking method calls in mock services
 */
interface MethodCall {
    method: string;
    args: unknown[];
    timestamp: number;
}

/**
 * Base class for test services with common functionality and call tracking
 */
export abstract class BaseTestService<T> extends Disposable {
    protected readonly data = new Map<string, T>();
    private readonly _methodCalls: MethodCall[] = [];

    protected getKey(...parts: string[]): string {
        return parts.join('::');
    }

    /**
     * Track a method call for verification in tests
     */
    protected trackCall(method: string, ...args: unknown[]): void {
        this._methodCalls.push({ method, args: [...args], timestamp: Date.now() });
    }

    /**
     * Get all method calls for verification
     */
    getMethodCalls(): readonly MethodCall[] {
        return [...this._methodCalls];
    }

    /**
     * Get calls for a specific method
     */
    getCallsFor(method: string): readonly MethodCall[] {
        return this._methodCalls.filter((call) => call.method === method);
    }

    /**
     * Clear method call history
     */
    clearCallHistory(): void {
        this._methodCalls.length = 0;
    }

    /**
     * Get the last call for a specific method
     */
    getLastCallFor(method: string): MethodCall | undefined {
        const calls = this.getCallsFor(method);
        return calls[calls.length - 1];
    }
}

/**
 * Test implementation that actually stores and retrieves data
 */
export class TestUsageService extends BaseTestService<IAccountUsage[]> implements IAuthenticationUsageService {
    declare readonly _serviceBrand: undefined;

    readAccountUsages(providerId: string, accountName: string): IAccountUsage[] {
        this.trackCall('readAccountUsages', providerId, accountName);
        return this.data.get(this.getKey(providerId, accountName)) || [];
    }

    addAccountUsage(
        providerId: string,
        accountName: string,
        scopes: readonly string[],
        extensionId: string,
        extensionName: string
    ): void {
        this.trackCall('addAccountUsage', providerId, accountName, scopes, extensionId, extensionName);
        const key = this.getKey(providerId, accountName);
        const usages = this.data.get(key) || [];
        usages.push({ extensionId, extensionName, scopes: [...scopes], lastUsed: Date.now() });
        this.data.set(key, usages);
    }

    removeAccountUsage(providerId: string, accountName: string): void {
        this.trackCall('removeAccountUsage', providerId, accountName);
        this.data.delete(this.getKey(providerId, accountName));
    }

    // Stub implementations for missing methods
    async initializeExtensionUsageCache(): Promise<void> {}
    extensionUsesAuth(_extensionId: string): Promise<boolean> {
        return Promise.resolve(false);
    }
}

export class TestAccessService extends BaseTestService<AllowedExtension[]> implements IAuthenticationAccessService {
    declare readonly _serviceBrand: undefined;
    private readonly _onDidChangeExtensionSessionAccess = this._register(
        new Emitter<{ providerId: string; accountName: string }>()
    );
    onDidChangeExtensionSessionAccess = this._onDidChangeExtensionSessionAccess.event;

    isAccessAllowed(providerId: string, accountName: string, extensionId: string): boolean | undefined {
        this.trackCall('isAccessAllowed', providerId, accountName, extensionId);
        const extensions = this.data.get(this.getKey(providerId, accountName)) || [];
        const extension = extensions.find((e) => e.id === extensionId);
        return extension?.allowed;
    }

    readAllowedExtensions(providerId: string, accountName: string): AllowedExtension[] {
        this.trackCall('readAllowedExtensions', providerId, accountName);
        return this.data.get(this.getKey(providerId, accountName)) || [];
    }

    updateAllowedExtensions(providerId: string, accountName: string, extensions: AllowedExtension[]): void {
        this.trackCall('updateAllowedExtensions', providerId, accountName, extensions);
        const key = this.getKey(providerId, accountName);
        const existing = this.data.get(key) || [];

        // Merge with existing data, updating or adding extensions
        const merged = [...existing];
        for (const ext of extensions) {
            const existingIndex = merged.findIndex((e) => e.id === ext.id);
            if (existingIndex >= 0) {
                merged[existingIndex] = ext;
            } else {
                merged.push(ext);
            }
        }

        this.data.set(key, merged);
        this._onDidChangeExtensionSessionAccess.fire({ providerId, accountName });
    }

    removeAllowedExtensions(providerId: string, accountName: string): void {
        this.trackCall('removeAllowedExtensions', providerId, accountName);
        this.data.delete(this.getKey(providerId, accountName));
    }
}

export class TestPreferencesService extends BaseTestService<string> {
    private readonly _onDidChangeAccountPreference = this._register(new Emitter<never>());
    onDidChangeAccountPreference = this._onDidChangeAccountPreference.event;

    getAccountPreference(clientId: string, providerId: string): string | undefined {
        return this.data.get(this.getKey(clientId, providerId));
    }

    updateAccountPreference(clientId: string, providerId: string, account: AuthenticationSessionAccount): void {
        this.data.set(this.getKey(clientId, providerId), account.label);
    }

    removeAccountPreference(clientId: string, providerId: string): void {
        this.data.delete(this.getKey(clientId, providerId));
    }
}

export class TestExtensionsService extends TestPreferencesService implements IAuthenticationExtensionsService {
    declare readonly _serviceBrand: undefined;

    // Stub implementations for methods we don't test
    updateSessionPreference(): void {}
    getSessionPreference(): string | undefined {
        return undefined;
    }
    removeSessionPreference(): void {}
    selectSession(): Promise<AuthenticationSession> {
        return Promise.resolve(createSession());
    }
    requestSessionAccess(): void {}
    requestNewSession(): Promise<void> {
        return Promise.resolve();
    }
    async updateNewSessionRequests(): Promise<void> {}
}

/**
 * Minimal authentication service mock that only implements what we need
 */
export class TestAuthenticationService
    extends BaseTestService<IAuthenticationProvider>
    implements IAuthenticationService
{
    declare readonly _serviceBrand: undefined;

    private readonly _onDidChangeSessions = this._register(
        new Emitter<{ providerId: string; label: string; event: AuthenticationSessionsChangeEvent }>()
    );
    private readonly _onDidRegisterAuthenticationProvider = this._register(
        new Emitter<AuthenticationProviderInformation>()
    );
    private readonly _onDidUnregisterAuthenticationProvider = this._register(
        new Emitter<AuthenticationProviderInformation>()
    );
    private readonly _onDidChangeDeclaredProviders = this._register(new Emitter<void>());

    onDidChangeSessions = this._onDidChangeSessions.event;
    onDidRegisterAuthenticationProvider = this._onDidRegisterAuthenticationProvider.event;
    onDidUnregisterAuthenticationProvider = this._onDidUnregisterAuthenticationProvider.event;
    onDidChangeDeclaredProviders = this._onDidChangeDeclaredProviders.event;

    private readonly accountsMap = new Map<string, AuthenticationSessionAccount[]>();

    registerAuthenticationProvider(id: string, provider: IAuthenticationProvider): void {
        this.data.set(id, provider);
        this._onDidRegisterAuthenticationProvider.fire({ id, label: provider.label });
    }

    getProviderIds(): string[] {
        return Array.from(this.data.keys());
    }

    isAuthenticationProviderRegistered(id: string): boolean {
        return this.data.has(id);
    }

    getProvider(id: string): IAuthenticationProvider {
        return this.data.get(id)!;
    }

    addAccounts(providerId: string, accounts: AuthenticationSessionAccount[]): void {
        this.accountsMap.set(providerId, accounts);
    }

    getAccounts(providerId: string): Promise<readonly AuthenticationSessionAccount[]> {
        return asPromise(() => {
            return this.accountsMap.get(providerId) || [];
        });
    }

    // All other methods are stubs since we don't test them
    get declaredProviders(): AuthenticationProviderInformation[] {
        return [];
    }
    isDynamicAuthenticationProvider(): boolean {
        return false;
    }
    getSessions(): Promise<readonly AuthenticationSession[]> {
        return Promise.resolve([]);
    }
    createSession(): Promise<AuthenticationSession> {
        return asPromise(() => {
            return createSession();
        });
    }
    async removeSession(): Promise<void> {}
    manageTrustedExtensionsForAccount(): void {}
    async removeAccountSessions(): Promise<void> {}
    registerDeclaredAuthenticationProvider(): void {}
    unregisterDeclaredAuthenticationProvider(): void {}
    unregisterAuthenticationProvider(): void {}
    registerAuthenticationProviderHostDelegate(): IDisposable {
        return { dispose: () => {} };
    }
    createDynamicAuthenticationProvider(
        ..._args: Parameters<IAuthenticationService['createDynamicAuthenticationProvider']>
    ): Promise<IAuthenticationProvider | undefined> {
        return Promise.resolve(undefined);
    }
    createOrGetXaaProvider(): Promise<string | undefined> {
        return Promise.resolve(undefined);
    }
    requestNewSession(): Promise<AuthenticationSession> {
        return asPromise(() => {
            return createSession();
        });
    }
    getSession(): Promise<AuthenticationSession | undefined> {
        return asPromise(() => {
            return createSession();
        });
    }
    getOrActivateProviderIdForServer(): Promise<string | undefined> {
        return Promise.resolve(undefined);
    }
    supportsHeimdallConnection(): boolean {
        return false;
    }
}
