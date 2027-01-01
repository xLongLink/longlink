/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { VSBuffer } from '@vswork/core/common/buffer.js';
import { SerializedError, transformErrorFromSerialization } from '@vswork/core/common/errors.js';
import { FileAccess } from '@vswork/core/common/network.js';
import { URI, UriComponents } from '@vswork/core/common/uri.js';
import { IExtensionLockService } from '@vswork/platform/extensions/common/extensionLock.js';
import { ExtensionIdentifier } from '@vswork/platform/extensions/common/extensions.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import {
    IRemoteConnectionData,
    ManagedRemoteConnection,
    RemoteConnection,
    RemoteConnectionType,
    ResolvedAuthority,
    WebSocketRemoteConnection
} from '@vswork/platform/remote/common/remoteAuthorityResolver.js';

import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { ExtensionHostKind } from '@/vs/workbench/services/extensions/common/extensionHostKind.js';
import { IExtensionDescriptionDelta } from '@/vs/workbench/services/extensions/common/extensionHostProtocol.js';
import { IExtensionHostProxy, IResolveAuthorityResult } from '@/vs/workbench/services/extensions/common/extensionHostProxy.js';
import {
    ActivationKind,
    ExtensionActivationReason,
    IExtensionService,
    IInternalExtensionService,
    MissingExtensionDependency
} from '@/vs/workbench/services/extensions/common/extensions.js';
import {
    extHostNamedCustomer,
    IExtHostContext,
    IInternalExtHostContext
} from '@/vs/workbench/services/extensions/common/extHostCustomers.js';
import { Dto } from '@/vs/workbench/services/extensions/common/proxyIdentifier.js';
import { ITimerService } from '@/vs/workbench/services/timer/browser/timerService.js';
import {
    ExtHostContext,
    ExtHostExtensionServiceShape,
    MainContext,
    MainThreadExtensionServiceShape
} from '@/vs/workbench/api/common/extHost.protocol.js';
import { MainThreadExtensionLocks } from '@/vs/workbench/api/browser/mainThreadExtensionLocks.js';

@extHostNamedCustomer(MainContext.MainThreadExtensionService)
export class MainThreadExtensionService implements MainThreadExtensionServiceShape {
    private readonly _extensionHostKind: ExtensionHostKind;
    private readonly _internalExtensionService: IInternalExtensionService;
    private readonly _extensionLocks: MainThreadExtensionLocks;

    constructor(
        extHostContext: IExtHostContext,
        @IExtensionService private readonly _extensionService: IExtensionService,
        @INotificationService
        private readonly _notificationService: INotificationService,
        @ITimerService private readonly _timerService: ITimerService,
        @IWorkbenchEnvironmentService
        protected readonly _environmentService: IWorkbenchEnvironmentService,
        @IExtensionLockService extensionLockService: IExtensionLockService
    ) {
        this._extensionHostKind = extHostContext.extensionHostKind;

        const internalExtHostContext = <IInternalExtHostContext>extHostContext;
        this._internalExtensionService = internalExtHostContext.internalExtensionService;
        const extHostExtensionService = extHostContext.getProxy(ExtHostContext.ExtHostExtensionService);
        this._extensionLocks = new MainThreadExtensionLocks(
            internalExtHostContext.isConnected,
            extHostExtensionService,
            extensionLockService
        );
        internalExtHostContext._setExtensionHostProxy(
            new ExtensionHostProxy(extHostExtensionService, this._extensionLocks)
        );
        internalExtHostContext._setAllMainProxyIdentifiers(Object.values(MainContext));
    }

    public dispose(): void {
        this._extensionLocks.dispose();
    }

    $getExtension(extensionId: string) {
        return this._extensionService.getExtension(extensionId);
    }
    $activateExtension(extensionId: ExtensionIdentifier, reason: ExtensionActivationReason): Promise<void> {
        return this._internalExtensionService._activateById(extensionId, reason);
    }
    $onWillActivateExtension(extensionId: ExtensionIdentifier): Promise<void> {
        return asPromise(() => {
            this._internalExtensionService._onWillActivateExtension(extensionId);
        });
    }
    $onDidActivateExtension(
        extensionId: ExtensionIdentifier,
        codeLoadingTime: number,
        activateCallTime: number,
        activateResolvedTime: number,
        activationReason: ExtensionActivationReason
    ): void {
        this._internalExtensionService._onDidActivateExtension(
            extensionId,
            codeLoadingTime,
            activateCallTime,
            activateResolvedTime,
            activationReason
        );
    }
    $onExtensionRuntimeError(extensionId: ExtensionIdentifier, data: SerializedError): void {
        const error = transformErrorFromSerialization(data);
        this._internalExtensionService._onExtensionRuntimeError(extensionId, error);
        console.error(`[${extensionId.value}]${error.message}`);
        console.error(error.stack);
    }
    $onExtensionActivationError(
        extensionId: ExtensionIdentifier,
        data: SerializedError,
        _missingExtensionDependency: MissingExtensionDependency | null
    ): Promise<void> {
        return asPromise(() => {
            const error = transformErrorFromSerialization(data);
            this._internalExtensionService._onDidActivateExtensionError(extensionId, error);
            if (!this._environmentService.isBuilt || this._environmentService.isExtensionDevelopment) {
                this._notificationService.error(error);
            } else {
                console.error(error.message);
            }
        });
    }

    $setPerformanceMarks(marks: PerformanceMark[]): Promise<void> {
        return asPromise(() => {
            if (this._extensionHostKind === ExtensionHostKind.LocalProcess) {
                this._timerService.setPerformanceMarks('localExtHost', marks);
            } else if (this._extensionHostKind === ExtensionHostKind.LocalWebWorker) {
                this._timerService.setPerformanceMarks('workerExtHost', marks);
            } else {
                this._timerService.setPerformanceMarks('remoteExtHost', marks);
            }
        });
    }

    $asBrowserUri(uri: UriComponents): Promise<UriComponents> {
        return asPromise(() => {
            return FileAccess.uriToBrowserUri(URI.revive(uri));
        });
    }

    $acquireExtensionLock(callId: string, extensionId: string): Promise<void> {
        return this._extensionLocks.acquire(callId, extensionId);
    }

    $releaseExtensionLock(callId: string): Promise<void> {
        return asPromise(() => {
            this._extensionLocks.release(callId);
        });
    }
}

class ExtensionHostProxy implements IExtensionHostProxy {
    constructor(
        private readonly _actual: ExtHostExtensionServiceShape,
        private readonly _extensionLocks: MainThreadExtensionLocks
    ) {}

    async resolveAuthority(remoteAuthority: string, resolveAttempt: number): Promise<IResolveAuthorityResult> {
        const resolved = reviveResolveAuthorityResult(
            await this._actual.$resolveAuthority(remoteAuthority, resolveAttempt)
        );
        return resolved;
    }
    async getCanonicalURI(remoteAuthority: string, uri: URI): Promise<URI | null> {
        const uriComponents = await this._actual.$getCanonicalURI(remoteAuthority, uri);
        return uriComponents ? URI.revive(uriComponents) : uriComponents;
    }
    startExtensionHost(extensionsDelta: IExtensionDescriptionDelta): Promise<void> {
        return this._actual.$startExtensionHost(extensionsDelta);
    }
    extensionTestsExecute(): Promise<number> {
        return this._actual.$extensionTestsExecute();
    }
    activateByEvent(activationEvent: string, activationKind: ActivationKind): Promise<void> {
        return this._actual.$activateByEvent(activationEvent, activationKind);
    }
    activate(extensionId: ExtensionIdentifier, reason: ExtensionActivationReason): Promise<boolean> {
        return this._actual.$activate(extensionId, reason);
    }
    setRemoteEnvironment(env: { [key: string]: string | null }): Promise<void> {
        return this._actual.$setRemoteEnvironment(env);
    }
    updateRemoteConnectionData(connectionData: IRemoteConnectionData): Promise<void> {
        return this._actual.$updateRemoteConnectionData(connectionData);
    }
    deltaExtensions(extensionsDelta: IExtensionDescriptionDelta): Promise<void> {
        return this._actual.$deltaExtensions(extensionsDelta);
    }
    drainExtensionLocks(): Promise<void> {
        return this._extensionLocks.drain();
    }
    test_latency(n: number): Promise<number> {
        return this._actual.$test_latency(n);
    }
    test_up(b: VSBuffer): Promise<number> {
        return this._actual.$test_up(b);
    }
    test_down(size: number): Promise<VSBuffer> {
        return this._actual.$test_down(size);
    }
}

function reviveResolveAuthorityResult(result: Dto<IResolveAuthorityResult>): IResolveAuthorityResult {
    if (result.type === 'ok') {
        return { type: 'ok', value: { ...result.value, authority: reviveResolvedAuthority(result.value.authority) } };
    } else {
        return result;
    }
}

function reviveResolvedAuthority(resolvedAuthority: Dto<ResolvedAuthority>): ResolvedAuthority {
    return { ...resolvedAuthority, connectTo: reviveConnection(resolvedAuthority.connectTo) };
}

function reviveConnection(connection: Dto<RemoteConnection>): RemoteConnection {
    if (connection.type === RemoteConnectionType.WebSocket) {
        return new WebSocketRemoteConnection(connection.host, connection.port);
    }
    return new ManagedRemoteConnection(connection.id);
}
