/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@vswork/core/common/event.js';
import Severity from '@vswork/core/common/severity.js';
import { URI } from '@vswork/core/common/uri.js';
import {
    getExtensionId,
    getGalleryExtensionId
} from '@vswork/platform/extensionManagement/common/extensionManagementUtil.js';
import {
    ExtensionIdentifier,
    ExtensionType,
    IExtension,
    IExtensionContributions,
    IExtensionDescription,
    TargetPlatform
} from '@vswork/platform/extensions/common/extensions.js';
import { ApiProposalName } from '@vswork/platform/extensions/common/extensionsApiProposals.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import { IV8Profile } from '@vswork/platform/profiling/common/profiling.js';

import { ExtensionHostKind } from '@/vs/workbench/services/extensions/common/extensionHostKind.js';
import { ExtensionRunningLocation } from '@/vs/workbench/services/extensions/common/extensionRunningLocation.js';
import { IExtensionPoint } from '@/vs/workbench/services/extensions/common/extensionsRegistry.js';

export const nullExtensionDescription = Object.freeze<IExtensionDescription>({
    identifier: new ExtensionIdentifier('nullExtensionDescription'),
    name: 'Null Extension Description',
    version: '0.0.0',
    publisher: 'vscode',
    engines: { vscode: '' },
    extensionLocation: URI.parse('void:location'),
    isBuiltin: false,
    targetPlatform: TargetPlatform.UNDEFINED,
    isUserBuiltin: false,
    isUnderDevelopment: false,
    preRelease: false
});

export type WebWorkerExtHostConfigValue = boolean | 'auto';
export const webWorkerExtHostConfig = 'extensions.webWorker';

export const IExtensionService = createDecorator<IExtensionService>('extensionService');

export interface IMessage {
    type: Severity;
    message: string;
    extensionId: ExtensionIdentifier;
    extensionPointId: string;
}

export interface IExtensionsStatus {
    id: ExtensionIdentifier;
    messages: IMessage[];
    activationStarted: boolean;
    activationTimes: ActivationTimes | undefined;
    runtimeErrors: Error[];
    runningLocation: ExtensionRunningLocation | null;
}

export class MissingExtensionDependency {
    constructor(readonly dependency: string) {}
}

/**
 * e.g.
 * ```
 * {
 *    startTime: 1511954813493000,
 *    endTime: 1511954835590000,
 *    deltas: [ 100, 1500, 123456, 1500, 100000 ],
 *    ids: [ 'idle', 'self', 'extension1', 'self', 'idle' ]
 * }
 * ```
 */
export interface IExtensionHostProfile {
    /**
     * Profiling start timestamp in microseconds.
     */
    startTime: number;
    /**
     * Profiling end timestamp in microseconds.
     */
    endTime: number;
    /**
     * Duration of segment in microseconds.
     */
    deltas: number[];
    /**
     * Segment identifier: extension id or one of the four known strings.
     */
    ids: ProfileSegmentId[];

    /**
     * Get the information as a .cpuprofile.
     */
    data: IV8Profile;

    /**
     * Get the aggregated time per segmentId
     */
    getAggregatedTimes(): Map<ProfileSegmentId, number>;
}

export interface IExtensionInspectInfo {
    readonly port: number;
    readonly host: string;
    readonly devtoolsUrl?: string;
    readonly devtoolsLabel?: string;
}

export function isProposedApiEnabled(extension: IExtensionDescription, proposal: ApiProposalName): boolean {
    if (!extension.enabledApiProposals) {
        return false;
    }
    return extension.enabledApiProposals.includes(proposal);
}

export function checkProposedApiEnabled(extension: IExtensionDescription, proposal: ApiProposalName): void {
    if (!isProposedApiEnabled(extension, proposal)) {
        throw new Error(
            `Extension '${extension.identifier.value}' CANNOT use API proposal: ${proposal}.\nIts package.json#enabledApiProposals-property declares: ${extension.enabledApiProposals?.join(', ') ?? '[]'} but NOT ${proposal}.\n The missing proposal MUST be added and you must start in extension development mode or use the following command line switch: --enable-proposed-api ${extension.identifier.value}`
        );
    }
}

/**
 * Extension id or one of the four known program states.
 */
export type ProfileSegmentId = string;

export interface ExtensionActivationReason {
    readonly startup: boolean;
    readonly extensionId: ExtensionIdentifier;
    readonly activationEvent: string;
}

export class ActivationTimes {
    constructor(
        public readonly codeLoadingTime: number,
        public readonly activateCallTime: number,
        public readonly activateResolvedTime: number,
        public readonly activationReason: ExtensionActivationReason
    ) {}
}

export class ExtensionPointContribution<T> {
    readonly description: IExtensionDescription;
    readonly value: T;

    constructor(description: IExtensionDescription, value: T) {
        this.description = description;
        this.value = value;
    }
}

export interface IWillActivateEvent {
    readonly event: string;
    readonly activation: Promise<void>;
    readonly activationKind: ActivationKind;
}

export interface IResponsiveStateChangeEvent {
    extensionHostKind: ExtensionHostKind;
    isResponsive: boolean;
    /**
     * Return the inspect port or `0`. `0` means inspection is not possible.
     */
    getInspectListener(tryEnableInspector: boolean): Promise<IExtensionInspectInfo | undefined>;
}

export const enum ActivationKind {
    Normal = 0,
    Immediate = 1
}

export interface WillStopExtensionHostsEvent {
    /**
     * A human readable reason for stopping the extension hosts
     * that e.g. can be shown in a confirmation dialog to the
     * user.
     */
    readonly reason: string;

    /**
     * A flag to indicate if the operation was triggered automatically
     */
    readonly auto: boolean;

    /**
     * Allows to veto the stopping of extension hosts. The veto can be a long running
     * operation.
     *
     * @param reason a human readable reason for vetoing the extension host stop in case
     * where the resolved `value: true`.
     */
    veto(value: boolean | Promise<boolean>, reason: string): void;
}

export interface IExtensionService {
    readonly _serviceBrand: undefined;

    /**
     * An event emitted when extensions are registered after their extension points got handled.
     *
     * This event will also fire on startup to signal the installed extensions.
     *
     * @returns the extensions that got registered
     */
    readonly onDidRegisterExtensions: Event<void>;

    /**
     * @event
     * Fired when extensions status changes.
     * The event contains the ids of the extensions that have changed.
     */
    readonly onDidChangeExtensionsStatus: Event<ExtensionIdentifier[]>;

    /**
     * Fired when the available extensions change (i.e. when extensions are added or removed).
     */
    readonly onDidChangeExtensions: Event<{
        readonly added: readonly IExtensionDescription[];
        readonly removed: readonly IExtensionDescription[];
    }>;

    /**
     * All registered extensions.
     * - List will be empty initially during workbench startup and will be filled with extensions as they are registered
     * - Listen to `onDidChangeExtensions` event for any changes to the extensions list. It will change as extensions get registered or de-reigstered.
     * - Listen to `onDidRegisterExtensions` event or wait for `whenInstalledExtensionsRegistered` promise to get the initial list of registered extensions.
     */
    readonly extensions: readonly IExtensionDescription[];

    /**
     * An event that is fired when activation happens.
     */
    readonly onWillActivateByEvent: Event<IWillActivateEvent>;

    /**
     * An event that is fired when an extension host changes its
     * responsive-state.
     */
    readonly onDidChangeResponsiveChange: Event<IResponsiveStateChangeEvent>;

    /**
     * Fired before stop of extension hosts happens. Allows listeners to veto against the
     * stop to prevent it from happening.
     */
    readonly onWillStop: Event<WillStopExtensionHostsEvent>;

    /**
     * Send an activation event and activate interested extensions.
     *
     * This will wait for the normal startup of the extension host(s).
     *
     * In extraordinary circumstances, if the activation event needs to activate
     * one or more extensions before the normal startup is finished, then you can use
     * `ActivationKind.Immediate`. Please do not use this flag unless really necessary
     * and you understand all consequences.
     */
    activateByEvent(activationEvent: string, activationKind?: ActivationKind): Promise<void>;

    /**
     * Send an activation ID and activate interested extensions.
     *
     */
    activateById(extensionId: ExtensionIdentifier, reason: ExtensionActivationReason): Promise<void>;

    /**
     * Determine if `activateByEvent(activationEvent)` has resolved already.
     *
     * i.e. the activation event is finished and all interested extensions are already active.
     */
    activationEventIsDone(activationEvent: string): boolean;

    /**
     * An promise that resolves when the installed extensions are registered after
     * their extension points got handled.
     */
    whenInstalledExtensionsRegistered(): Promise<boolean>;

    /**
     * Return a specific extension
     * @param id An extension id
     */
    getExtension(id: string): Promise<IExtensionDescription | undefined>;

    /**
     * Returns `true` if the given extension can be added. Otherwise `false`.
     * @param extension An extension
     */
    canAddExtension(extension: IExtensionDescription): boolean;

    /**
     * Returns `true` if the given extension can be removed. Otherwise `false`.
     * @param extension An extension
     */
    canRemoveExtension(extension: IExtensionDescription): boolean;

    /**
     * Read all contributions to an extension point.
     */
    readExtensionPointContributions<T extends IExtensionContributions[keyof IExtensionContributions]>(
        extPoint: IExtensionPoint<T>
    ): Promise<ExtensionPointContribution<T>[]>;

    /**
     * Get information about extensions status.
     */
    getExtensionsStatus(): { [id: string]: IExtensionsStatus };

    /**
     * Return the inspect ports (if inspection is possible) for extension hosts of kind `extensionHostKind`.
     */
    getInspectPorts(
        extensionHostKind: ExtensionHostKind,
        tryEnableInspector: boolean
    ): Promise<IExtensionInspectInfo[]>;

    /**
     * Stops the extension hosts.
     *
     * @param reason a human readable reason for stopping the extension hosts. This maybe
     * can be presented to the user when showing dialogs.
     *
     * @param auto indicates if the operation was triggered by an automatic action
     *
     * @returns a promise that resolves to `true` if the extension hosts were stopped, `false`
     * if the operation was vetoed by listeners of the `onWillStop` event.
     */
    stopExtensionHosts(reason: string, auto?: boolean): Promise<boolean>;

    /**
     * Starts the extension hosts. If updates are provided, the extension hosts are started with the given updates.
     */
    startExtensionHosts(updates?: {
        readonly toAdd: readonly IExtension[];
        readonly toRemove: readonly string[];
    }): Promise<void>;

    /**
     * Modify the environment of the remote extension host
     * @param env New properties for the remote extension host
     */
    setRemoteEnvironment(env: { [key: string]: string | null }): Promise<void>;
}

export interface IInternalExtensionService {
    _activateById(extensionId: ExtensionIdentifier, reason: ExtensionActivationReason): Promise<void>;
    _onWillActivateExtension(extensionId: ExtensionIdentifier): void;
    _onDidActivateExtension(
        extensionId: ExtensionIdentifier,
        codeLoadingTime: number,
        activateCallTime: number,
        activateResolvedTime: number,
        activationReason: ExtensionActivationReason
    ): void;
    _onDidActivateExtensionError(extensionId: ExtensionIdentifier, error: Error): void;
    _onExtensionRuntimeError(extensionId: ExtensionIdentifier, err: Error): void;
}

export interface ProfileSession {
    stop(): Promise<IExtensionHostProfile>;
}

export function toExtension(extensionDescription: IExtensionDescription): IExtension {
    return {
        type: extensionDescription.isBuiltin ? ExtensionType.System : ExtensionType.User,
        isBuiltin: extensionDescription.isBuiltin || extensionDescription.isUserBuiltin,
        identifier: {
            id: getGalleryExtensionId(extensionDescription.publisher, extensionDescription.name),
            uuid: extensionDescription.uuid
        },
        manifest: extensionDescription,
        location: extensionDescription.extensionLocation,
        targetPlatform: extensionDescription.targetPlatform,
        validations: [],
        isValid: true,
        preRelease: extensionDescription.preRelease,
        publisherDisplayName: extensionDescription.publisherDisplayName
    };
}

export function toExtensionDescription(extension: IExtension, isUnderDevelopment?: boolean): IExtensionDescription {
    const id = getExtensionId(extension.manifest.publisher, extension.manifest.name);
    return {
        id,
        identifier: new ExtensionIdentifier(id),
        isBuiltin: extension.type === ExtensionType.System,
        isUserBuiltin: extension.type === ExtensionType.User && extension.isBuiltin,
        isUnderDevelopment: !!isUnderDevelopment,
        extensionLocation: extension.location,
        uuid: extension.identifier.uuid,
        targetPlatform: extension.targetPlatform,
        publisherDisplayName: extension.publisherDisplayName,
        preRelease: extension.preRelease,
        ...extension.manifest
    };
}

export class NullExtensionService implements IExtensionService {
    declare readonly _serviceBrand: undefined;
    readonly onDidRegisterExtensions: Event<void> = Event.None;
    readonly onDidChangeExtensionsStatus: Event<ExtensionIdentifier[]> = Event.None;
    onDidChangeExtensions: IExtensionService['onDidChangeExtensions'] = Event.None;
    readonly onWillActivateByEvent: Event<IWillActivateEvent> = Event.None;
    readonly onDidChangeResponsiveChange: Event<IResponsiveStateChangeEvent> = Event.None;
    readonly onWillStop: Event<WillStopExtensionHostsEvent> = Event.None;
    readonly extensions = [];
    activateByEvent(_activationEvent: string): Promise<void> {
        return Promise.resolve(undefined);
    }
    activateById(_extensionId: ExtensionIdentifier, _reason: ExtensionActivationReason): Promise<void> {
        return Promise.resolve(undefined);
    }
    activationEventIsDone(_activationEvent: string): boolean {
        return false;
    }
    whenInstalledExtensionsRegistered(): Promise<boolean> {
        return Promise.resolve(true);
    }
    getExtension() {
        return Promise.resolve(undefined);
    }
    readExtensionPointContributions<T>(_extPoint: IExtensionPoint<T>): Promise<ExtensionPointContribution<T>[]> {
        return Promise.resolve([]);
    }
    getExtensionsStatus(): { [id: string]: IExtensionsStatus } {
        return Object.create(null) as Record<string, IExtensionsStatus>;
    }
    getInspectPorts(
        _extensionHostKind: ExtensionHostKind,
        _tryEnableInspector: boolean
    ): Promise<IExtensionInspectInfo[]> {
        return Promise.resolve([]);
    }
    stopExtensionHosts(): Promise<boolean> {
        return Promise.resolve(true);
    }
    async startExtensionHosts(): Promise<void> {}
    async setRemoteEnvironment(_env: { [key: string]: string | null }): Promise<void> {}
    canAddExtension(): boolean {
        return false;
    }
    canRemoveExtension(): boolean {
        return false;
    }
}
