/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { handleAsync, onUnexpectedError } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import { Disposable, MutableDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { isNumber } from '@vswork/core/common/types.js';
import { URI, UriComponents } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { extHostNamedCustomer, IExtHostContext } from '@/vs/workbench/services/extensions/common/extHostCustomers.js';
import {
    Extensions,
    IOutputChannel,
    IOutputChannelRegistry,
    IOutputService,
    OUTPUT_VIEW_ID,
    OutputChannelUpdateMode
} from '@/vs/workbench/services/output/common/output.js';
import {
    IStatusbarEntry,
    IStatusbarEntryAccessor,
    IStatusbarService,
    StatusbarAlignment
} from '@/vs/workbench/services/statusbar/browser/statusbar.js';
import { IViewsService } from '@/vs/workbench/services/views/common/viewsService.js';
import {
    ExtHostContext,
    ExtHostOutputServiceShape,
    MainContext,
    MainThreadOutputServiceShape
} from '@/vs/workbench/api/common/extHost.protocol.js';

@extHostNamedCustomer(MainContext.MainThreadOutputService)
export class MainThreadOutputService extends Disposable implements MainThreadOutputServiceShape {
    private static _extensionIdPool = new Map<string, number>();

    private readonly _proxy: ExtHostOutputServiceShape;
    private readonly _outputService: IOutputService;
    private readonly _viewsService: IViewsService;
    private readonly _configurationService: IConfigurationService;
    private readonly _statusbarService: IStatusbarService;

    private readonly _outputStatusItem = this._register(new MutableDisposable<IStatusbarEntryAccessor>());

    constructor(
        extHostContext: IExtHostContext,
        @IOutputService outputService: IOutputService,
        @IViewsService viewsService: IViewsService,
        @IConfigurationService configurationService: IConfigurationService,
        @IStatusbarService statusbarService: IStatusbarService
    ) {
        super();
        this._outputService = outputService;
        this._viewsService = viewsService;
        this._configurationService = configurationService;
        this._statusbarService = statusbarService;

        this._proxy = extHostContext.getProxy(ExtHostContext.ExtHostOutputService);

        const setVisibleChannel = () => {
            const visibleChannel = this._viewsService.isViewVisible(OUTPUT_VIEW_ID)
                ? this._outputService.getActiveChannel()
                : undefined;
            this._proxy.$setVisibleChannel(visibleChannel ? visibleChannel.id : null);
            this._outputStatusItem.value = undefined;
        };
        this._register(
            Event.any<unknown>(
                this._outputService.onActiveOutputChannel,
                Event.filter(this._viewsService.onDidChangeViewVisibility, ({ id }) => id === OUTPUT_VIEW_ID)
            )(() => setVisibleChannel())
        );
        setVisibleChannel();
    }

    public $register(
        label: string,
        file: UriComponents,
        languageId: string | undefined,
        extensionId: string
    ): Promise<string> {
        return asPromise(() => {
            const idCounter = (MainThreadOutputService._extensionIdPool.get(extensionId) || 0) + 1;
            MainThreadOutputService._extensionIdPool.set(extensionId, idCounter);
            const id = `extension-output-${extensionId}-#${idCounter}-${label}`;
            const resource = URI.revive(file);

            Registry.as<IOutputChannelRegistry>(Extensions.OutputChannels).registerChannel({
                id,
                label,
                source: { resource },
                log: false,
                languageId,
                extensionId
            });
            this._register(toDisposable(handleAsync(() => this.$dispose(id))));
            return id;
        });
    }

    public $update(channelId: string, mode: OutputChannelUpdateMode, till?: number): Promise<void> {
        return asPromise(() => {
            const channel = this._getChannel(channelId);
            if (channel) {
                if (mode === OutputChannelUpdateMode.Append) {
                    channel.update(mode);
                } else if (isNumber(till)) {
                    channel.update(mode, till);
                }
            }
        });
    }

    public $reveal(channelId: string, preserveFocus: boolean): Promise<void> {
        return asPromise(() => {
            const channel = this._getChannel(channelId);
            if (!channel) {
                return;
            }

            const viewsToShowQuietly =
                this._configurationService.getValue<Record<string, boolean> | undefined>(
                    'workbench.view.showQuietly'
                ) ?? {};
            if (!this._viewsService.isViewVisible(OUTPUT_VIEW_ID) && viewsToShowQuietly[OUTPUT_VIEW_ID]) {
                this._showChannelQuietly(channel);
                return;
            }

            this._outputService.showChannel(channel.id, preserveFocus)?.catch(onUnexpectedError);
        });
    }

    // Show status bar indicator
    private _showChannelQuietly(channel: IOutputChannel) {
        const statusProperties: IStatusbarEntry = {
            name: localize('status.showOutput', 'Show Output'),
            text: '$(output)',
            ariaLabel: localize('status.showOutputAria', 'Show {0} Output Channel', channel.label),
            command: `workbench.action.output.show.${channel.id}`,
            tooltip: localize('status.showOutputTooltip', 'Show {0} Output Channel', channel.label),
            kind: 'prominent'
        };

        if (!this._outputStatusItem.value) {
            this._outputStatusItem.value = this._statusbarService.addEntry(
                statusProperties,
                'status.view.showQuietly',
                StatusbarAlignment.RIGHT,
                {
                    location: { id: 'status.notifications', priority: Number.NEGATIVE_INFINITY },
                    alignment: StatusbarAlignment.LEFT
                }
            );
        } else {
            this._outputStatusItem.value.update(statusProperties);
        }
    }

    public $close(channelId: string): Promise<void> {
        return asPromise(() => {
            if (this._viewsService.isViewVisible(OUTPUT_VIEW_ID)) {
                const activeChannel = this._outputService.getActiveChannel();
                if (activeChannel && channelId === activeChannel.id) {
                    this._viewsService.closeView(OUTPUT_VIEW_ID);
                }
            }
        });
    }

    public $dispose(channelId: string): Promise<void> {
        return asPromise(() => {
            const channel = this._getChannel(channelId);
            channel?.dispose();
        });
    }

    private _getChannel(channelId: string): IOutputChannel | undefined {
        return this._outputService.getChannel(channelId);
    }
}
