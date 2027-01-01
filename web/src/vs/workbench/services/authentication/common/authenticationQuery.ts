/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@vswork/core/common/event.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';

import { AuthenticationSessionAccount } from '@/vs/workbench/services/authentication/common/authentication.js';

/**
 * Statistics about authentication usage
 */
export interface IAuthenticationUsageStats {
    readonly totalSessions: number;
    readonly totalAccounts: number;
    readonly recentActivity: { readonly accountName: string; readonly lastUsed: number; readonly usageCount: number }[];
}

/**
 * Information about entities using authentication within a provider
 */
export interface IActiveEntities {
    readonly extensions: string[];
}

/**
 * Base query interface with common properties
 */
export interface IBaseQuery {
    readonly providerId: string;
}

/**
 * Query interface for operations on a specific account within a provider
 */
export interface IAccountQuery extends IBaseQuery {
    readonly accountName: string;

    /**
     * Get operations for a specific extension on this account
     * @param extensionId The extension id
     * @returns An account-extension query interface
     */
    extension(extensionId: string): IAccountExtensionQuery;

    /**
     * Get operations for all extensions on this account
     * @returns An account-extensions query interface
     */
    extensions(): IAccountExtensionsQuery;

    /**
     * Remove all authentication data for this account
     */
    remove(): void;
}

/**
 * Query interface for operations on a specific extension within a specific account
 */
export interface IAccountExtensionQuery extends IBaseQuery {
    readonly accountName: string;
    readonly extensionId: string;

    /**
     * Check if this extension is allowed to access this account
     * @returns True if allowed, false if denied, undefined if not yet decided
     */
    isAccessAllowed(): boolean | undefined;

    /**
     * Set access permission for this extension on this account
     * @param allowed True to allow, false to deny access
     * @param extensionName Optional extension name for display purposes
     */
    setAccessAllowed(allowed: boolean, extensionName?: string): void;

    /**
     * Add usage record for this extension on this account
     * @param scopes The scopes that were used
     * @param extensionName The extension name for display purposes
     */
    addUsage(scopes: readonly string[], extensionName: string): void;

    /**
     * Get usage history for this extension on this account
     * @returns Array of usage records
     */
    getUsage(): {
        readonly extensionId: string;
        readonly extensionName: string;
        readonly scopes: readonly string[];
        readonly lastUsed: number;
    }[];

    /**
     * Remove all usage data for this extension on this account
     */
    removeUsage(): void;

    /**
     * Set this account as the preferred account for this extension
     */
    setAsPreferred(): void;

    /**
     * Check if this account is the preferred account for this extension
     */
    isPreferred(): boolean;

    /**
     * Check if this extension is trusted (defined in product.json)
     * @returns True if the extension is trusted, false otherwise
     */
    isTrusted(): boolean;
}

/**
 * Query interface for operations on all extensions within a specific account
 */
export interface IAccountExtensionsQuery extends IBaseQuery {
    readonly accountName: string;

    /**
     * Get all extensions that have access to this account with their trusted state
     * @returns Array of objects containing extension data including trusted state
     */
    getAllowedExtensions(): { id: string; name: string; allowed?: boolean; lastUsed?: number; trusted?: boolean }[];

    /**
     * Grant access to this account for all specified extensions
     * @param extensionIds Array of extension IDs to grant access to
     */
    allowAccess(extensionIds: string[]): void;

    /**
     * Remove access to this account for all specified extensions
     * @param extensionIds Array of extension IDs to remove access from
     */
    removeAccess(extensionIds: string[]): void;

    /**
     * Execute a callback for each extension that has used this account
     * @param callback Function to execute for each extension
     */
    forEach(callback: (extensionQuery: IAccountExtensionQuery) => void): void;
}

/**
 * Query interface for operations on a specific extension within a provider
 */
export interface IProviderExtensionQuery extends IBaseQuery {
    readonly extensionId: string;

    /**
     * Get the preferred account for this extension within this provider
     * @returns The account name, or undefined if no preference is set
     */
    getPreferredAccount(): string | undefined;

    /**
     * Set the preferred account for this extension within this provider
     * @param account The account to set as preferred
     */
    setPreferredAccount(account: AuthenticationSessionAccount): void;

    /**
     * Remove the account preference for this extension within this provider
     */
    removeAccountPreference(): void;
}

/**
 * Query interface for provider-scoped operations
 */
export interface IProviderQuery extends IBaseQuery {
    /**
     * Get operations for a specific account within this provider
     * @param accountName The account name
     * @returns An account query interface
     */
    account(accountName: string): IAccountQuery;

    /**
     * Get operations for a specific extension within this provider
     * @param extensionId The extension id
     * @returns A provider-extension query interface
     */
    extension(extensionId: string): IProviderExtensionQuery;

    /**
     * Get information about active entities within this provider
     * @returns Information about entities that have used authentication
     */
    getActiveEntities(): Promise<IActiveEntities>;

    /**
     * Get all account names for this provider
     * @returns Array of account names
     */
    getAccountNames(): Promise<string[]>;

    /**
     * Get usage statistics for this provider
     * @returns Usage statistics
     */
    getUsageStats(): Promise<IAuthenticationUsageStats>;

    /**
     * Execute a callback for each account in this provider
     * @param callback Function to execute for each account
     */
    forEachAccount(callback: (accountQuery: IAccountQuery) => void): Promise<void>;
}

/**
 * Query interface for extension-scoped operations (cross-provider)
 */
export interface IExtensionQuery {
    readonly extensionId: string;

    /**
     * Get all providers where this extension has access
     * @param includeInternal Whether to include internal providers (starting with INTERNAL_AUTH_PROVIDER_PREFIX)
     * @returns Array of provider IDs
     */
    getProvidersWithAccess(includeInternal?: boolean): Promise<string[]>;

    /**
     * Get account preferences for this extension across all providers
     * @param includeInternal Whether to include internal providers (starting with INTERNAL_AUTH_PROVIDER_PREFIX)
     * @returns Map of provider ID to account name
     */
    getAllAccountPreferences(includeInternal?: boolean): Map<string, string>;

    /**
     * Get operations for this extension within a specific provider
     * @param providerId The provider ID
     * @returns A provider-extension query interface
     */
    provider(providerId: string): IProviderExtensionQuery;
}

/**
 * Main authentication query service interface
 */
export const IAuthenticationQueryService = createDecorator<IAuthenticationQueryService>('IAuthenticationQueryService');
export interface IAuthenticationQueryService {
    readonly _serviceBrand: undefined;

    /**
     * Fires when authentication preferences change
     */
    readonly onDidChangePreferences: Event<{
        readonly providerId: string;
        readonly entityType: 'extension';
        readonly entityIds: string[];
    }>;

    /**
     * Fires when authentication access permissions change
     */
    readonly onDidChangeAccess: Event<{ readonly providerId: string; readonly accountName: string }>;

    /**
     * Get operations for a specific authentication provider
     * @param providerId The authentication provider id
     * @returns A provider query interface
     */
    provider(providerId: string): IProviderQuery;

    /**
     * Get operations for a specific extension across all providers
     * @param extensionId The extension id
     * @returns An extension query interface
     */
    extension(extensionId: string): IExtensionQuery;

    /**
     * Get all available provider IDs
     * @returns Array of provider IDs
     */
    getProviderIds(): string[];

    /**
     * Clear all authentication data (for testing/debugging purposes)
     * @param confirmation Must be 'CLEAR_ALL_AUTH_DATA' to confirm
     * @param includeInternal Whether to include internal providers (defaults to true for complete clearing)
     */
    clearAllData(confirmation: 'CLEAR_ALL_AUTH_DATA', includeInternal?: boolean): Promise<void>;
}
