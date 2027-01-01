/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@/vs/base/common/event.js';
import { DidUninstallExtensionEvent, DidUpdateExtensionMetadata, IExtensionManagementService, ILocalExtension, InstallExtensionResult, Metadata } from '@/vs/platform/extensionManagement/common/extensionManagement.js';
import { IExtension } from '@/vs/platform/extensions/common/extensions.js';
import { createDecorator, refineServiceDecorator } from '@/vs/platform/instantiation/common/instantiation.js';

export type DidChangeProfileEvent = { readonly added: ILocalExtension[]; readonly removed: ILocalExtension[] };

export const IProfileAwareExtensionManagementService = refineServiceDecorator<
    IExtensionManagementService,
    IProfileAwareExtensionManagementService
>(IExtensionManagementService);
export interface IProfileAwareExtensionManagementService extends IExtensionManagementService {
    readonly onProfileAwareDidInstallExtensions: Event<readonly InstallExtensionResult[]>;
    readonly onProfileAwareDidUninstallExtension: Event<DidUninstallExtensionEvent>;
    readonly onProfileAwareDidUpdateExtensionMetadata: Event<DidUpdateExtensionMetadata>;
    readonly onDidChangeProfile: Event<DidChangeProfileEvent>;
}

export interface IExtensionManagementServer {
    readonly id: string;
    readonly label: string;
    readonly extensionManagementService: IProfileAwareExtensionManagementService;
}

export const enum ExtensionInstallLocation {
    Local = 1,
    Remote,
    Web
}

export const IExtensionManagementServerService = createDecorator<IExtensionManagementServerService>(
    'extensionManagementServerService'
);
export interface IExtensionManagementServerService {
    readonly _serviceBrand: undefined;
    readonly localExtensionManagementServer: IExtensionManagementServer | null;
    readonly remoteExtensionManagementServer: IExtensionManagementServer | null;
    readonly webExtensionManagementServer: IExtensionManagementServer | null;
    getExtensionManagementServer(extension: IExtension): IExtensionManagementServer | null;
    getExtensionInstallLocation(extension: IExtension): ExtensionInstallLocation | null;
}

export const enum EnablementState {
    DisabledByTrustRequirement,
    DisabledByExtensionKind,
    DisabledByEnvironment,
    EnabledByEnvironment,
    DisabledByMalicious,
    DisabledByVirtualWorkspace,
    DisabledByInvalidExtension,
    DisabledByAllowlist,
    DisabledByExtensionDependency,
    DisabledGlobally,
    DisabledWorkspace,
    EnabledGlobally,
    EnabledWorkspace
}

export const IWorkbenchExtensionEnablementService =
    createDecorator<IWorkbenchExtensionEnablementService>('extensionEnablementService');

export interface IWorkbenchExtensionEnablementService {
    readonly _serviceBrand: undefined;

    /**
     * Event to listen on for extension enablement changes
     */
    readonly onEnablementChanged: Event<readonly IExtension[]>;

    /**
     * Returns the enablement state for the given extension
     */
    getEnablementState(extension: IExtension): EnablementState;

    /**
     * Returns the enablement states for the given extensions
     * @param extensions list of extensions
     * @param workspaceTypeOverrides Workspace type overrides
     */
    getEnablementStates(extensions: IExtension[], workspaceTypeOverrides?: { trusted?: boolean }): EnablementState[];

    /**
     * Returns the enablement states for the dependencies of the given extension
     */
    getDependenciesEnablementStates(extension: IExtension): [IExtension, EnablementState][];

    /**
     * Returns `true` if the enablement can be changed.
     */
    canChangeEnablement(extension: IExtension): boolean;

    /**
     * Returns `true` if the enablement can be changed.
     */
    canChangeWorkspaceEnablement(extension: IExtension): boolean;

    /**
     * Returns `true` if the given extension is enabled.
     */
    isEnabled(extension: IExtension): boolean;

    /**
     * Returns `true` if the given enablement state is enabled enablement state.
     */
    isEnabledEnablementState(enablementState: EnablementState): boolean;

    /**
     * Returns `true` if the given extension identifier is disabled globally.
     * Extensions can be disabled globally or in workspace or both.
     * If an extension is disabled in both then enablement state shows only workspace.
     * This will
     */
    isDisabledGlobally(extension: IExtension): boolean;

    /**
     * Enable or disable the given extension.
     * if `workspace` is `true` then enablement is done for workspace, otherwise globally.
     *
     * Returns a promise that resolves to boolean value.
     * if resolves to `true` then requires restart for the change to take effect.
     *
     * Throws error if enablement is requested for workspace and there is no workspace
     */
    setEnablement(extensions: IExtension[], state: EnablementState): Promise<boolean[]>;

    /**
     * Updates the enablement state of the extensions when workspace trust changes.
     */
    updateExtensionsEnablementsWhenWorkspaceTrustChanges(): Promise<void>;
}

export interface IScannedExtension extends IExtension {
    readonly metadata?: Metadata;
}
