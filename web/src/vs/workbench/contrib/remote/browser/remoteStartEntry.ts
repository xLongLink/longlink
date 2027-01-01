/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { WorkbenchActionExecutedClassification, WorkbenchActionExecutedEvent } from '@vswork/core/common/actions.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import * as nls from '@vswork/core/nls.js';
import { Action2, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IContextKeyService, RawContextKey } from '@vswork/platform/contextkey/common/contextkey.js';
import { IExtensionManagementService } from '@vswork/platform/extensionManagement/common/extensionManagement.js';
import { ExtensionIdentifier } from '@vswork/platform/extensions/common/extensions.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';

import { IWorkbenchContribution } from '@/vs/workbench/common/contributions.js';
import { IWorkbenchExtensionEnablementService } from '@/vs/workbench/services/extensionManagement/common/extensionManagement.js';

export const showStartEntryInWeb = new RawContextKey<boolean>('showRemoteStartEntryInWeb', false);
export class RemoteStartEntry extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.remoteStartEntry';

    private static readonly REMOTE_WEB_START_ENTRY_ACTIONS_COMMAND_ID =
        'workbench.action.remote.showWebStartEntryActions';

    private readonly remoteExtensionId: string;
    private readonly startCommand: string;

    constructor(
        @ICommandService private readonly commandService: ICommandService,
        @IProductService private readonly productService: IProductService,
        @IExtensionManagementService
        private readonly extensionManagementService: IExtensionManagementService,
        @IWorkbenchExtensionEnablementService
        private readonly extensionEnablementService: IWorkbenchExtensionEnablementService,
        @ITelemetryService private readonly telemetryService: ITelemetryService,
        @IContextKeyService private readonly contextKeyService: IContextKeyService
    ) {
        super();

        const remoteExtensionTips = this.productService.remoteExtensionTips?.tunnel;
        this.startCommand = remoteExtensionTips?.startEntry?.startCommand ?? '';
        this.remoteExtensionId = remoteExtensionTips?.extensionId ?? '';

        this._init()?.catch(onUnexpectedError);
        this.registerActions();
        this.registerListeners();
    }

    private registerActions(): void {
        const category = nls.localize2('remote.category', 'Remote');

        // Show Remote Start Action
        const showWebRemoteStartActions = () => this.showWebRemoteStartActions();
        this._register(
            registerAction2(
                class extends Action2 {
                    constructor() {
                        super({
                            id: RemoteStartEntry.REMOTE_WEB_START_ENTRY_ACTIONS_COMMAND_ID,
                            category,
                            title: nls.localize2('remote.showWebStartEntryActions', 'Show Remote Start Entry for web'),
                            f1: false
                        });
                    }

                    async run(): Promise<void> {
                        await showWebRemoteStartActions();
                    }
                }
            )
        );
    }

    private registerListeners(): void {
        this._register(
            this.extensionEnablementService.onEnablementChanged((result) => {
                for (const ext of result) {
                    if (ExtensionIdentifier.equals(this.remoteExtensionId, ext.identifier.id)) {
                        if (this.extensionEnablementService.isEnabled(ext)) {
                            showStartEntryInWeb.bindTo(this.contextKeyService).set(true);
                        } else {
                            showStartEntryInWeb.bindTo(this.contextKeyService).set(false);
                        }
                    }
                }
            })
        );
    }

    private async _init(): Promise<void> {
        // Check if installed and enabled
        const installed = (await this.extensionManagementService.getInstalled()).find((value) =>
            ExtensionIdentifier.equals(value.identifier.id, this.remoteExtensionId)
        );
        if (installed) {
            if (this.extensionEnablementService.isEnabled(installed)) {
                showStartEntryInWeb.bindTo(this.contextKeyService).set(true);
            }
        }
    }

    private showWebRemoteStartActions() {
        this.commandService.executeCommand(this.startCommand)?.catch(onUnexpectedError);
        this.telemetryService.publicLog2<WorkbenchActionExecutedEvent, WorkbenchActionExecutedClassification>(
            'workbenchActionExecuted',
            { id: this.startCommand, from: 'remote start entry' }
        );
        return Promise.resolve();
    }
}
