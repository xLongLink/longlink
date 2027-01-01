/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter } from '@vswork/core/common/event.js';
import { Disposable, IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import * as nls from '@vswork/core/nls.js';
import { IExtensionDescription } from '@vswork/platform/extensions/common/extensions.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import {
    DisposableTunnel,
    ProvidedOnAutoForward,
    ProvidedPortAttributes,
    RemoteTunnel,
    TunnelCreationOptions,
    TunnelOptions,
    TunnelPrivacyId
} from '@vswork/platform/tunnel/common/tunnel.js';
import * as vscode from 'vscode';

import { CandidatePort } from '@/vs/workbench/services/remote/common/tunnelModel.js';
import {
    ExtHostTunnelServiceShape,
    MainContext,
    MainThreadTunnelServiceShape,
    PortAttributesSelector,
    TunnelDto
} from '@/vs/workbench/api/common/extHost.protocol.js';
import { IExtHostInitDataService } from '@/vs/workbench/api/common/extHostInitDataService.js';
import { IExtHostRpcService } from '@/vs/workbench/api/common/extHostRpcService.js';
import * as types from '@/vs/workbench/api/common/extHostTypes.js';

class ExtensionTunnel extends DisposableTunnel implements vscode.Tunnel {}

export const TunnelDtoConverter = {
    fromApiTunnel(this: void, tunnel: vscode.Tunnel): TunnelDto {
        return {
            remoteAddress: tunnel.remoteAddress,
            localAddress: tunnel.localAddress,
            public: !!tunnel.public,
            privacy: tunnel.privacy ?? (tunnel.public ? TunnelPrivacyId.Public : TunnelPrivacyId.Private),
            protocol: tunnel.protocol
        };
    },
    fromServiceTunnel(this: void, tunnel: RemoteTunnel): TunnelDto {
        return {
            remoteAddress: { host: tunnel.tunnelRemoteHost, port: tunnel.tunnelRemotePort },
            localAddress: tunnel.localAddress,
            public: tunnel.privacy !== TunnelPrivacyId.ConstantPrivate,
            privacy: tunnel.privacy,
            protocol: tunnel.protocol
        };
    }
};

export interface Tunnel extends vscode.Disposable {
    remote: { port: number; host: string };
    localAddress: string;
}

export interface IExtHostTunnelService extends ExtHostTunnelServiceShape {
    readonly _serviceBrand: undefined;
    openTunnel(extension: IExtensionDescription, forward: TunnelOptions): Promise<vscode.Tunnel | undefined>;
    getTunnels(): Promise<vscode.TunnelDescription[]>;
    onDidChangeTunnels: vscode.Event<void>;
    setTunnelFactory(
        provider: vscode.RemoteAuthorityResolver | undefined,
        managedRemoteAuthority: vscode.ManagedResolvedAuthority | undefined
    ): Promise<IDisposable>;
    registerPortsAttributesProvider(
        portSelector: PortAttributesSelector,
        provider: vscode.PortAttributesProvider
    ): IDisposable;
    registerTunnelProvider(
        provider: vscode.TunnelProvider,
        information: vscode.TunnelInformation
    ): Promise<IDisposable>;
    hasTunnelProvider(): Promise<boolean>;
}

export const IExtHostTunnelService = createDecorator<IExtHostTunnelService>('IExtHostTunnelService');

export class ExtHostTunnelService extends Disposable implements IExtHostTunnelService {
    readonly _serviceBrand: undefined;
    protected readonly _proxy: MainThreadTunnelServiceShape;
    private _forwardPortProvider:
        | ((
              tunnelOptions: TunnelOptions,
              tunnelCreationOptions: TunnelCreationOptions,
              token?: vscode.CancellationToken
          ) => PromiseLike<vscode.Tunnel | undefined> | undefined)
        | undefined;
    private _showCandidatePort: (host: string, port: number, detail: string) => PromiseLike<boolean> = () => {
        return Promise.resolve(true);
    };
    private _extensionTunnels: Map<string, Map<number, { tunnel: vscode.Tunnel; disposeListener: IDisposable }>> =
        new Map();
    private _onDidChangeTunnels: Emitter<void> = this._register(new Emitter<void>());
    onDidChangeTunnels: vscode.Event<void> = this._onDidChangeTunnels.event;

    private _providerHandleCounter: number = 0;
    private _portAttributesProviders: Map<
        number,
        { provider: vscode.PortAttributesProvider; selector: PortAttributesSelector }
    > = new Map();

    constructor(
        @IExtHostRpcService extHostRpc: IExtHostRpcService,
        @IExtHostInitDataService initData: IExtHostInitDataService,
        @ILogService protected readonly logService: ILogService
    ) {
        super();
        this._proxy = extHostRpc.getProxy(MainContext.MainThreadTunnelService);
    }

    async openTunnel(extension: IExtensionDescription, forward: TunnelOptions): Promise<vscode.Tunnel | undefined> {
        this.logService.trace(
            `ForwardedPorts: (ExtHostTunnelService) ${extension.identifier.value} called openTunnel API for ${forward.remoteAddress.host}:${forward.remoteAddress.port}.`
        );
        const tunnel = await this._proxy.$openTunnel(forward, extension.displayName);
        if (tunnel) {
            const disposableTunnel: vscode.Tunnel = new ExtensionTunnel(
                tunnel.remoteAddress,
                tunnel.localAddress,
                () => {
                    return this._proxy.$closeTunnel(tunnel.remoteAddress);
                }
            );
            this._register(disposableTunnel);
            return disposableTunnel;
        }
        return undefined;
    }

    async getTunnels(): Promise<vscode.TunnelDescription[]> {
        return this._proxy.$getTunnels();
    }
    private nextPortAttributesProviderHandle(): number {
        return this._providerHandleCounter++;
    }

    registerPortsAttributesProvider(
        portSelector: PortAttributesSelector,
        provider: vscode.PortAttributesProvider
    ): vscode.Disposable {
        if (portSelector.portRange === undefined && portSelector.commandPattern === undefined) {
            this.logService.error('PortAttributesProvider must specify either a portRange or a commandPattern');
        }
        const providerHandle = this.nextPortAttributesProviderHandle();
        this._portAttributesProviders.set(providerHandle, { selector: portSelector, provider });

        this._proxy.$registerPortsAttributesProvider(portSelector, providerHandle)?.catch(onUnexpectedError);
        return new types.Disposable(() => {
            this._portAttributesProviders.delete(providerHandle);
            this._proxy.$unregisterPortsAttributesProvider(providerHandle)?.catch(onUnexpectedError);
        });
    }

    async $providePortAttributes(
        handles: number[],
        ports: number[],
        pid: number | undefined,
        commandLine: string | undefined,
        cancellationToken: vscode.CancellationToken
    ): Promise<ProvidedPortAttributes[]> {
        const providedAttributes: { providedAttributes: vscode.PortAttributes | null | undefined; port: number }[] = [];
        for (const handle of handles) {
            const provider = this._portAttributesProviders.get(handle);
            if (!provider) {
                return [];
            }
            providedAttributes.push(
                ...(await Promise.all(
                    ports.map(async (port) => {
                        let providedAttributes: vscode.PortAttributes | null | undefined;
                        try {
                            providedAttributes = await provider.provider.providePortAttributes(
                                { port, pid, commandLine },
                                cancellationToken
                            );
                        } catch {
                            // Call with old signature for breaking API change
                            providedAttributes = await (
                                provider.provider.providePortAttributes as unknown as (
                                    port: number,
                                    pid: number | undefined,
                                    commandLine: string | undefined,
                                    token: vscode.CancellationToken
                                ) => vscode.ProviderResult<vscode.PortAttributes>
                            )(port, pid, commandLine, cancellationToken);
                        }
                        return { providedAttributes, port };
                    })
                ))
            );
        }

        const allAttributes = <{ providedAttributes: vscode.PortAttributes; port: number }[]>(
            providedAttributes.filter((attribute) => !!attribute.providedAttributes)
        );

        return allAttributes.length > 0
            ? allAttributes.map((attributes) => {
                  return {
                      autoForwardAction: <ProvidedOnAutoForward>(
                          (<unknown>attributes.providedAttributes.autoForwardAction)
                      ),
                      port: attributes.port
                  };
              })
            : [];
    }

    async $registerCandidateFinder(_enable: boolean): Promise<void> {}

    registerTunnelProvider(
        provider: vscode.TunnelProvider,
        information: vscode.TunnelInformation
    ): Promise<IDisposable> {
        if (this._forwardPortProvider) {
            throw new Error(
                'A tunnel provider has already been registered. Only the first tunnel provider to be registered will be used.'
            );
        }
        this._forwardPortProvider = async (
            tunnelOptions: TunnelOptions,
            tunnelCreationOptions: TunnelCreationOptions
        ) => {
            const result = await provider.provideTunnel(tunnelOptions, tunnelCreationOptions, CancellationToken.None);
            return result ?? undefined;
        };

        const tunnelFeatures = information.tunnelFeatures
            ? {
                  elevation: !!information.tunnelFeatures?.elevation,
                  privacyOptions: information.tunnelFeatures?.privacyOptions,
                  protocol:
                      information.tunnelFeatures.protocol === undefined ? true : information.tunnelFeatures.protocol
              }
            : undefined;

        this._proxy.$setTunnelProvider(tunnelFeatures, true)?.catch(onUnexpectedError);
        return Promise.resolve(
            toDisposable(() => {
                this._forwardPortProvider = undefined;
                this._proxy.$setTunnelProvider(undefined, false)?.catch(onUnexpectedError);
            })
        );
    }

    hasTunnelProvider(): Promise<boolean> {
        return this._proxy.$hasTunnelProvider();
    }

    /**
     * Applies the tunnel metadata and factory found in the remote authority
     * resolver to the tunnel system.
     *
     * `managedRemoteAuthority` should be be passed if the resolver returned on.
     * If this is the case, the tunnel cannot be connected to via a websocket from
     * the share process, so a synethic tunnel factory is used as a default.
     */
    setTunnelFactory(
        provider: vscode.RemoteAuthorityResolver | undefined,
        managedRemoteAuthority: vscode.ManagedResolvedAuthority | undefined
    ): Promise<IDisposable> {
        return asPromise(() => {
            // Do not wait for any of the proxy promises here.
            // It will delay startup and there is nothing that needs to be waited for.
            if (provider) {
                if (provider.candidatePortSource !== undefined) {
                    this._proxy.$setCandidatePortSource(provider.candidatePortSource)?.catch(onUnexpectedError);
                }
                if (provider.showCandidatePort) {
                    this._showCandidatePort = provider.showCandidatePort;
                    this._proxy.$setCandidateFilter()?.catch(onUnexpectedError);
                }
                const tunnelFactory =
                    provider.tunnelFactory ??
                    (managedRemoteAuthority ? this.makeManagedTunnelFactory(managedRemoteAuthority) : undefined);
                if (tunnelFactory) {
                    this._forwardPortProvider = tunnelFactory;
                    let privacyOptions = provider.tunnelFeatures?.privacyOptions ?? [];
                    if (provider.tunnelFeatures?.public && privacyOptions.length === 0) {
                        privacyOptions = [
                            {
                                id: 'private',
                                label: nls.localize('tunnelPrivacy.private', 'Private'),
                                themeIcon: 'lock'
                            },
                            { id: 'public', label: nls.localize('tunnelPrivacy.public', 'Public'), themeIcon: 'eye' }
                        ];
                    }

                    const tunnelFeatures = provider.tunnelFeatures
                        ? {
                              elevation: !!provider.tunnelFeatures?.elevation,
                              public: !!provider.tunnelFeatures?.public,
                              privacyOptions,
                              protocol: true
                          }
                        : undefined;

                    this._proxy.$setTunnelProvider(tunnelFeatures, !!provider.tunnelFactory)?.catch(onUnexpectedError);
                }
            } else {
                this._forwardPortProvider = undefined;
            }
            return toDisposable(() => {
                this._forwardPortProvider = undefined;
            });
        });
    }

    protected makeManagedTunnelFactory(
        _authority: vscode.ManagedResolvedAuthority
    ): vscode.RemoteAuthorityResolver['tunnelFactory'] {
        return undefined; // may be overridden
    }

    async $closeTunnel(remote: { host: string; port: number }, silent?: boolean): Promise<void> {
        if (this._extensionTunnels.has(remote.host)) {
            const hostMap = this._extensionTunnels.get(remote.host)!;
            if (hostMap.has(remote.port)) {
                if (silent) {
                    hostMap.get(remote.port)!.disposeListener.dispose();
                }
                await hostMap.get(remote.port)!.tunnel.dispose();
                hostMap.delete(remote.port);
            }
        }
    }

    $onDidTunnelsChange(): Promise<void> {
        return asPromise(() => {
            this._onDidChangeTunnels.fire();
        });
    }

    async $forwardPort(
        tunnelOptions: TunnelOptions,
        tunnelCreationOptions: TunnelCreationOptions
    ): Promise<TunnelDto | string | undefined> {
        if (this._forwardPortProvider) {
            try {
                this.logService.trace('ForwardedPorts: (ExtHostTunnelService) Getting tunnel from provider.');
                const providedPort = this._forwardPortProvider(tunnelOptions, tunnelCreationOptions);
                this.logService.trace('ForwardedPorts: (ExtHostTunnelService) Got tunnel promise from provider.');
                if (providedPort !== undefined) {
                    const tunnel = await providedPort;
                    this.logService.trace(
                        'ForwardedPorts: (ExtHostTunnelService) Successfully awaited tunnel from provider.'
                    );
                    if (tunnel === undefined) {
                        this.logService.error('ForwardedPorts: (ExtHostTunnelService) Resolved tunnel is undefined');
                        return undefined;
                    }
                    if (!this._extensionTunnels.has(tunnelOptions.remoteAddress.host)) {
                        this._extensionTunnels.set(tunnelOptions.remoteAddress.host, new Map());
                    }
                    const disposeListener = this._register(
                        tunnel.onDidDispose(() => {
                            this.logService.trace(
                                `ForwardedPorts: (ExtHostTunnelService) Extension fired tunnel's onDidDispose.`
                            );
                            return this._proxy.$closeTunnel(tunnel.remoteAddress);
                        })
                    );
                    this._extensionTunnels
                        .get(tunnelOptions.remoteAddress.host)!
                        .set(tunnelOptions.remoteAddress.port, { tunnel, disposeListener });
                    return TunnelDtoConverter.fromApiTunnel(tunnel);
                } else {
                    this.logService.trace('ForwardedPorts: (ExtHostTunnelService) Tunnel is undefined');
                }
            } catch (e) {
                this.logService.trace('ForwardedPorts: (ExtHostTunnelService) tunnel provider error');
                if (e instanceof Error) {
                    return e.message;
                }
            }
        }
        return undefined;
    }

    async $applyCandidateFilter(candidates: CandidatePort[]): Promise<CandidatePort[]> {
        const filter = await Promise.all(
            candidates.map((candidate) =>
                this._showCandidatePort(candidate.host, candidate.port, candidate.detail ?? '')
            )
        );
        const result = candidates.filter((candidate, index) => filter[index]);
        this.logService.trace(
            `ForwardedPorts: (ExtHostTunnelService) filtered from ${candidates.map((port) => port.port).join(', ')} to ${result.map((port) => port.port).join(', ')}`
        );
        return result;
    }
}
