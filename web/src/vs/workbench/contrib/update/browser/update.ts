/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@/vs/base/common/errors.js';
import { Disposable, MutableDisposable } from '@/vs/base/common/lifecycle.js';
import * as nls from '@/vs/nls.js';
import { MenuId, MenuRegistry } from '@/vs/platform/actions/common/actions.js';
import { CommandsRegistry } from '@/vs/platform/commands/common/commands.js';
import {
    ContextKeyExpr,
    IContextKey,
    IContextKeyService,
    RawContextKey
} from '@/vs/platform/contextkey/common/contextkey.js';
import { IDialogService } from '@/vs/platform/dialogs/common/dialogs.js';
import { IProductService } from '@/vs/platform/product/common/productService.js';
import { IUpdateService, State as UpdateState, StateType } from '@/vs/platform/update/common/update.js';

import { IWorkbenchContribution } from '@/vs/workbench/common/contributions.js';
import { IActivityService, IBadge, NumberBadge, ProgressBadge } from '@/vs/workbench/services/activity/common/activity.js';
import { IHostService } from '@/vs/workbench/services/host/browser/host.js';
import { UpdateGlobalActivityBadgeVisibleContext } from '@/vs/workbench/contrib/update/common/update.js';

export const CONTEXT_UPDATE_STATE = new RawContextKey<string>('updateState', StateType.Uninitialized);

/**
 * Appends update-related menu items to the given menu. This registers menu items
 * for all update states (idle, checking, downloading, etc.) that show the current
 * update status. The underlying commands (`update.check`, `update.restart`, etc.)
 * must be registered separately.
 */
export function appendUpdateMenuItems(menuId: MenuId, group: string): void {
    MenuRegistry.appendMenuItem(menuId, {
        group,
        command: { id: 'update.check', title: nls.localize('checkForUpdates', 'Check for Updates...') },
        when: CONTEXT_UPDATE_STATE.isEqualTo(StateType.Idle)
    });

    MenuRegistry.appendMenuItem(menuId, {
        group,
        command: {
            id: 'update.checking',
            title: nls.localize('checkingForUpdates2', 'Checking for Updates...'),
            precondition: ContextKeyExpr.false()
        },
        when: CONTEXT_UPDATE_STATE.isEqualTo(StateType.CheckingForUpdates)
    });

    MenuRegistry.appendMenuItem(menuId, {
        group,
        command: { id: 'update.downloadNow', title: nls.localize('download update_1', 'Download Update (1)') },
        when: CONTEXT_UPDATE_STATE.isEqualTo(StateType.AvailableForDownload)
    });

    MenuRegistry.appendMenuItem(menuId, {
        group,
        command: {
            id: 'update.downloading',
            title: nls.localize('DownloadingUpdate', 'Downloading Update...'),
            precondition: ContextKeyExpr.false()
        },
        when: CONTEXT_UPDATE_STATE.isEqualTo(StateType.Downloading)
    });

    MenuRegistry.appendMenuItem(menuId, {
        group,
        command: { id: 'update.install', title: nls.localize('installUpdate...', 'Install Update... (1)') },
        when: CONTEXT_UPDATE_STATE.isEqualTo(StateType.Downloaded)
    });

    MenuRegistry.appendMenuItem(menuId, {
        group,
        command: {
            id: 'update.updating',
            title: nls.localize('installingUpdate', 'Installing Update...'),
            precondition: ContextKeyExpr.false()
        },
        when: CONTEXT_UPDATE_STATE.isEqualTo(StateType.Updating)
    });

    MenuRegistry.appendMenuItem(menuId, {
        group,
        command: {
            id: 'update.cancelling',
            title: nls.localize('cancellingUpdateMenuEntry', 'Cancelling Update...'),
            precondition: ContextKeyExpr.false()
        },
        when: CONTEXT_UPDATE_STATE.isEqualTo(StateType.Cancelling)
    });

    MenuRegistry.appendMenuItem(menuId, {
        group,
        order: 2,
        command: { id: 'update.restart', title: nls.localize('restartToUpdate', 'Restart to Update (1)') },
        when: CONTEXT_UPDATE_STATE.isEqualTo(StateType.Ready)
    });
}

export class UpdateContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.update.status';

    private readonly badgeDisposable = this._register(new MutableDisposable());
    private updateStateContextKey: IContextKey<string>;

    constructor(
        @IDialogService private readonly dialogService: IDialogService,
        @IUpdateService private readonly updateService: IUpdateService,
        @IActivityService private readonly activityService: IActivityService,
        @IContextKeyService private readonly contextKeyService: IContextKeyService,
        @IProductService private readonly productService: IProductService,
        @IHostService private readonly hostService: IHostService
    ) {
        super();
        this.updateStateContextKey = CONTEXT_UPDATE_STATE.bindTo(contextKeyService);

        this._register(updateService.onStateChange(this.onUpdateStateChange.bind(this)));

        const updateGlobalActivityBadgeContextKeys = new Set(UpdateGlobalActivityBadgeVisibleContext.keys());
        this._register(
            contextKeyService.onDidChangeContext((e) => {
                if (e.affectsSome(updateGlobalActivityBadgeContextKeys)) {
                    this.updateBadge(this.updateService.state);
                }
            })
        );

        this.onUpdateStateChange(this.updateService.state)?.catch(onUnexpectedError);

        this.registerGlobalActivityActions();
    }

    private async onUpdateStateChange(state: UpdateState): Promise<void> {
        this.updateStateContextKey.set(state.type);

        this.updateBadge(state);
        if (
            state.type === StateType.Idle &&
            state.notAvailable &&
            !state.error &&
            (await this.hostService.hadLastFocus())
        ) {
            await this.dialogService.info(
                nls.localize('noUpdatesAvailable', 'There are currently no updates available.')
            );
        }
    }

    private updateBadge(state: UpdateState): void {
        let badge: IBadge | undefined;

        if (
            state.type === StateType.AvailableForDownload ||
            state.type === StateType.Downloaded ||
            state.type === StateType.Ready
        ) {
            badge = new NumberBadge(1, () =>
                nls.localize('updateIsReady', 'New {0} update available.', this.productService.nameShort)
            );
        } else if (state.type === StateType.CheckingForUpdates) {
            badge = new ProgressBadge(() =>
                nls.localize('checkingForUpdates', 'Checking for {0} updates...', this.productService.nameShort)
            );
        } else if (state.type === StateType.Downloading || state.type === StateType.Overwriting) {
            badge = new ProgressBadge(() =>
                nls.localize('downloading', 'Downloading {0} update...', this.productService.nameShort)
            );
        } else if (state.type === StateType.Updating) {
            badge = new ProgressBadge(() => nls.localize('updating', 'Updating {0}...', this.productService.nameShort));
        } else if (state.type === StateType.Cancelling) {
            badge = new ProgressBadge(() =>
                nls.localize('cancellingUpdate', 'Cancelling {0} update...', this.productService.nameShort)
            );
        }

        this.badgeDisposable.clear();

        if (badge && this.contextKeyService.contextMatchesRules(UpdateGlobalActivityBadgeVisibleContext)) {
            this.badgeDisposable.value = this.activityService.showGlobalActivity({ badge });
        }
    }

    private registerGlobalActivityActions(): void {
        CommandsRegistry.registerCommand('update.check', () => this.updateService.checkForUpdates(true));
        CommandsRegistry.registerCommand('update.checking', () => {});
        CommandsRegistry.registerCommand('update.downloadNow', () => this.updateService.downloadUpdate(true));
        CommandsRegistry.registerCommand('update.downloading', () => {});
        CommandsRegistry.registerCommand('update.install', () => this.updateService.applyUpdate());
        CommandsRegistry.registerCommand('update.updating', () => {});
        CommandsRegistry.registerCommand('update.cancelling', () => {});
        CommandsRegistry.registerCommand('update.restart', () => this.updateService.quitAndInstall());
        CommandsRegistry.registerCommand('_update.state', () => this.updateService.state);

        appendUpdateMenuItems(MenuId.GlobalActivity, '7_update');
    }
}
