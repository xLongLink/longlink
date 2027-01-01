/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@vswork/core/common/codicons.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { isWeb, OperatingSystem } from '@vswork/core/common/platform.js';
import Severity from '@vswork/core/common/severity.js';
import { localize } from '@vswork/core/nls.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { ILinkDescriptor } from '@vswork/platform/opener/browser/link.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { getRemoteName, getRemoteServerRootPath } from '@vswork/platform/remote/common/remoteHosts.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';

import { IWorkbenchContribution } from '@/vs/workbench/common/contributions.js';
import { IBannerService } from '@/vs/workbench/services/banner/browser/bannerService.js';
import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { IHostService } from '@/vs/workbench/services/host/browser/host.js';
import {
    IRemoteAgentService,
    remoteConnectionLatencyMeasurer
} from '@/vs/workbench/services/remote/common/remoteAgentService.js';

const REMOTE_UNSUPPORTED_CONNECTION_CHOICE_KEY = 'remote.unsupportedConnectionChoice';
const BANNER_REMOTE_UNSUPPORTED_CONNECTION_DISMISSED_KEY = 'workbench.banner.remote.unsupportedConnection.dismissed';
const BANNER_REMOTE_ARM32_DEPRECATION_DISMISSED_KEY = 'workbench.banner.remote.arm32Deprecation.dismissed';

export class InitialRemoteConnectionHealthContribution implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.initialRemoteConnectionHealth';

    constructor(
        @IRemoteAgentService
        private readonly _remoteAgentService: IRemoteAgentService,
        @IWorkbenchEnvironmentService
        private readonly _environmentService: IWorkbenchEnvironmentService,
        @ITelemetryService private readonly _telemetryService: ITelemetryService,
        @IBannerService private readonly bannerService: IBannerService,
        @IDialogService private readonly dialogService: IDialogService,
        @IOpenerService private readonly openerService: IOpenerService,
        @IHostService private readonly hostService: IHostService,
        @IStorageService private readonly storageService: IStorageService,
        @IProductService private readonly productService: IProductService
    ) {
        if (this._environmentService.remoteAuthority) {
            this._checkInitialRemoteConnectionHealth()?.catch(onUnexpectedError);
        }
    }

    private async _confirmConnection(): Promise<boolean> {
        const enum ConnectionChoice {
            Allow = 1,
            LearnMore = 2,
            Cancel = 0
        }

        const { result, checkboxChecked } = await this.dialogService.prompt<ConnectionChoice>({
            type: Severity.Warning,
            message: localize(
                'unsupportedGlibcWarning',
                'You are about to connect to an OS version that is unsupported by {0}.',
                this.productService.nameLong
            ),
            buttons: [
                {
                    label: localize({ key: 'allow', comment: ['&& denotes a mnemonic'] }, '&&Allow'),
                    run: () => ConnectionChoice.Allow
                },
                {
                    label: localize({ key: 'learnMore', comment: ['&& denotes a mnemonic'] }, '&&Learn More'),
                    run: async () => {
                        await this.openerService.open('https://aka.ms/vscode-remote/faq/old-linux');
                        return ConnectionChoice.LearnMore;
                    }
                }
            ],
            cancelButton: { run: () => ConnectionChoice.Cancel },
            checkbox: { label: localize('remember', 'Do not show again') }
        });

        if (result === ConnectionChoice.LearnMore) {
            return await this._confirmConnection();
        }

        const allowed = result === ConnectionChoice.Allow;
        if (allowed && checkboxChecked) {
            this.storageService.store(
                `${REMOTE_UNSUPPORTED_CONNECTION_CHOICE_KEY}.${this._environmentService.remoteAuthority}`,
                allowed,
                StorageScope.PROFILE,
                StorageTarget.MACHINE
            );
        }

        return allowed;
    }

    private async _checkInitialRemoteConnectionHealth(): Promise<void> {
        try {
            const environment = await this._remoteAgentService.getRawEnvironment();
            const isArm32Server = environment?.os === OperatingSystem.Linux && environment.arch === 'arm';

            if (environment && environment.isUnsupportedGlibc) {
                let allowed = this.storageService.getBoolean(
                    `${REMOTE_UNSUPPORTED_CONNECTION_CHOICE_KEY}.${this._environmentService.remoteAuthority}`,
                    StorageScope.PROFILE
                );
                if (allowed === undefined) {
                    allowed = await this._confirmConnection();
                }
                if (allowed) {
                    this._showVersionedBanner(
                        'unsupportedGlibcWarning.banner',
                        BANNER_REMOTE_UNSUPPORTED_CONNECTION_DISMISSED_KEY,
                        localize(
                            'unsupportedGlibcWarning.banner',
                            'You are connected to an OS version that is unsupported by {0}.',
                            this.productService.nameLong
                        ),
                        [
                            {
                                label: localize('unsupportedGlibcBannerLearnMore', 'Learn More'),
                                href: 'https://aka.ms/vscode-remote/faq/old-linux'
                            }
                        ]
                    );
                } else {
                    this.hostService
                        .openWindow({ forceReuseWindow: true, remoteAuthority: null })
                        ?.catch(onUnexpectedError);
                    return;
                }
            }

            if (isArm32Server) {
                this._showVersionedBanner(
                    'arm32ServerDeprecation.banner',
                    BANNER_REMOTE_ARM32_DEPRECATION_DISMISSED_KEY,
                    localize(
                        'arm32ServerDeprecation.banner',
                        'Support for 32-bit ARM remote servers is deprecated and will be removed in a future release of {0}.',
                        this.productService.nameLong
                    ),
                    [
                        {
                            label: localize('arm32ServerDeprecationBannerLearnMore', 'Learn More'),
                            href: 'https://aka.ms/vscode-remote-linux-arm-32-eol'
                        }
                    ]
                );
            }

            type RemoteConnectionSuccessClassification = {
                owner: 'alexdima';
                comment: 'The initial connection succeeded';
                web: { classification: 'SystemMetaData'; purpose: 'PerformanceAndHealth'; comment: 'Is web ui.' };
                connectionTimeMs: {
                    classification: 'SystemMetaData';
                    purpose: 'PerformanceAndHealth';
                    comment: 'Time, in ms, until connected';
                };
                remoteName: {
                    classification: 'SystemMetaData';
                    purpose: 'PerformanceAndHealth';
                    comment: 'The name of the resolver.';
                };
                tunnelName?: {
                    classification: 'SystemMetaData';
                    purpose: 'FeatureInsight';
                    comment: 'The name of the tunnel for tunnel connections.';
                };
            };
            type RemoteConnectionSuccessEvent = {
                web: boolean;
                connectionTimeMs: number | undefined;
                remoteName: string | undefined;
                tunnelName?: string;
            };
            this._telemetryService.publicLog2<RemoteConnectionSuccessEvent, RemoteConnectionSuccessClassification>(
                'remoteConnectionSuccess',
                {
                    web: isWeb,
                    connectionTimeMs: await this._remoteAgentService.getConnection()?.getInitialConnectionTimeMs(),
                    remoteName: getRemoteName(this._environmentService.remoteAuthority),
                    tunnelName: getRemoteServerRootPath(this._environmentService.remoteAuthority)
                }
            );

            await this._measureExtHostLatency();
        } catch (err) {
            type RemoteConnectionFailureClassification = {
                owner: 'alexdima';
                comment: 'The initial connection failed';
                web: { classification: 'SystemMetaData'; purpose: 'PerformanceAndHealth'; comment: 'Is web ui.' };
                remoteName: {
                    classification: 'SystemMetaData';
                    purpose: 'PerformanceAndHealth';
                    comment: 'The name of the resolver.';
                };
                connectionTimeMs: {
                    classification: 'SystemMetaData';
                    purpose: 'PerformanceAndHealth';
                    comment: 'Time, in ms, until connection failure';
                };
                message: {
                    classification: 'SystemMetaData';
                    purpose: 'PerformanceAndHealth';
                    comment: 'Error message';
                };
            };
            type RemoteConnectionFailureEvent = {
                web: boolean;
                remoteName: string | undefined;
                connectionTimeMs: number | undefined;
                message: string;
            };
            this._telemetryService.publicLog2<RemoteConnectionFailureEvent, RemoteConnectionFailureClassification>(
                'remoteConnectionFailure',
                {
                    web: isWeb,
                    connectionTimeMs: await this._remoteAgentService.getConnection()?.getInitialConnectionTimeMs(),
                    remoteName: getRemoteName(this._environmentService.remoteAuthority),
                    message: err instanceof Error ? err.message : ''
                }
            );
        }
    }

    private _showVersionedBanner(
        id: string,
        storageKey: string,
        message: string,
        actions?: ReadonlyArray<ILinkDescriptor>
    ): void {
        const bannerDismissedVersion = this.storageService.get(storageKey, StorageScope.PROFILE) ?? '';
        // Ignore patch versions and dismiss the banner if the major and minor versions match.
        const shouldShowBanner =
            bannerDismissedVersion.slice(0, bannerDismissedVersion.lastIndexOf('.')) !==
            this.productService.version.slice(0, this.productService.version.lastIndexOf('.'));
        if (!shouldShowBanner) {
            return;
        }

        this.bannerService.show({
            id,
            message,
            actions,
            icon: Codicon.warning,
            closeLabel: localize(
                'remoteBannerDoNotShowAgainThisVersion',
                'Do not show again in v{0}',
                this.productService.version
            ),
            onClose: () => {
                this.storageService.store(
                    storageKey,
                    this.productService.version,
                    StorageScope.PROFILE,
                    StorageTarget.MACHINE
                );
            }
        });
    }

    private async _measureExtHostLatency() {
        const measurement = await remoteConnectionLatencyMeasurer.measure(this._remoteAgentService);
        if (measurement === undefined) {
            return;
        }

        type RemoteConnectionLatencyClassification = {
            owner: 'connor4312';
            comment: 'The latency to the remote extension host';
            web: {
                classification: 'SystemMetaData';
                purpose: 'PerformanceAndHealth';
                comment: 'Whether this is running on web';
            };
            remoteName: {
                classification: 'SystemMetaData';
                purpose: 'PerformanceAndHealth';
                comment: 'Anonymized remote name';
            };
            latencyMs: {
                classification: 'SystemMetaData';
                purpose: 'PerformanceAndHealth';
                comment: 'Latency to the remote, in milliseconds';
            };
        };
        type RemoteConnectionLatencyEvent = { web: boolean; remoteName: string | undefined; latencyMs: number };

        this._telemetryService.publicLog2<RemoteConnectionLatencyEvent, RemoteConnectionLatencyClassification>(
            'remoteConnectionLatency',
            {
                web: isWeb,
                remoteName: getRemoteName(this._environmentService.remoteAuthority),
                latencyMs: measurement.current
            }
        );
    }
}
