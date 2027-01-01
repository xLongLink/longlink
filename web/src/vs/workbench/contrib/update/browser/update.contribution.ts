/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import '@vswork/platform/update/common/update.config.contribution.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize2 } from '@vswork/core/nls.js';
import { Action2, MenuId, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { IsWebContext } from '@vswork/platform/contextkey/common/contextkeys.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import product from '@vswork/platform/product/common/product.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IUpdateService, StateType } from '@vswork/platform/update/common/update.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { CONTEXT_UPDATE_STATE, SwitchProductQualityContribution, UpdateContribution } from '@/vs/workbench/contrib/update/browser/update.js';
import { UpdateTitleBarContribution } from '@/vs/workbench/contrib/update/browser/updateTitleBarEntry.js';

registerWorkbenchContribution2(UpdateContribution.ID, UpdateContribution, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(
    SwitchProductQualityContribution.ID,
    SwitchProductQualityContribution,
    WorkbenchPhase.AfterRestored
);
registerWorkbenchContribution2(UpdateTitleBarContribution.ID, UpdateTitleBarContribution, WorkbenchPhase.AfterRestored);

// Update

export class CheckForUpdateAction extends Action2 {
    constructor() {
        super({
            id: 'update.checkForUpdate',
            title: localize2('checkForUpdates', 'Check for Updates...'),
            category: { value: product.nameShort, original: product.nameShort },
            f1: true,
            precondition: CONTEXT_UPDATE_STATE.isEqualTo(StateType.Idle)
        });
    }

    async run(accessor: ServicesAccessor): Promise<void> {
        const updateService = accessor.get(IUpdateService);
        return updateService.checkForUpdates(true);
    }
}

class DownloadUpdateAction extends Action2 {
    constructor() {
        super({
            id: 'update.downloadUpdate',
            title: localize2('downloadUpdate', 'Download Update'),
            category: { value: product.nameShort, original: product.nameShort },
            f1: true,
            precondition: CONTEXT_UPDATE_STATE.isEqualTo(StateType.AvailableForDownload)
        });
    }

    async run(accessor: ServicesAccessor): Promise<void> {
        await accessor.get(IUpdateService).downloadUpdate(true);
    }
}

class InstallUpdateAction extends Action2 {
    constructor() {
        super({
            id: 'update.installUpdate',
            title: localize2('installUpdate', 'Install Update'),
            category: { value: product.nameShort, original: product.nameShort },
            f1: true,
            precondition: CONTEXT_UPDATE_STATE.isEqualTo(StateType.Downloaded)
        });
    }

    async run(accessor: ServicesAccessor): Promise<void> {
        await accessor.get(IUpdateService).applyUpdate();
    }
}

class RestartToUpdateAction extends Action2 {
    constructor() {
        super({
            id: 'update.restartToUpdate',
            title: localize2('restartToUpdate', 'Restart to Update'),
            category: { value: product.nameShort, original: product.nameShort },
            f1: true,
            precondition: CONTEXT_UPDATE_STATE.isEqualTo(StateType.Ready)
        });
    }

    async run(accessor: ServicesAccessor): Promise<void> {
        await accessor.get(IUpdateService).quitAndInstall();
    }
}

class DownloadAction extends Action2 {
    static readonly ID = 'workbench.action.download';
    static readonly AVAILABLE = !!product.downloadUrl;

    constructor() {
        super({
            id: DownloadAction.ID,
            title: localize2('openDownloadPage', 'Download {0}', product.nameLong),
            precondition: IsWebContext, // Only show when running in a web browser
            f1: true,
            menu: [{ id: MenuId.StatusBarWindowIndicatorMenu, when: IsWebContext }]
        });
    }

    run(accessor: ServicesAccessor): void {
        const productService = accessor.get(IProductService);
        const openerService = accessor.get(IOpenerService);

        if (productService.downloadUrl) {
            openerService.open(URI.parse(productService.downloadUrl))?.catch(onUnexpectedError);
        }
    }
}

if (DownloadAction.AVAILABLE) {
    registerAction2(DownloadAction);
}
registerAction2(CheckForUpdateAction);
registerAction2(DownloadUpdateAction);
registerAction2(InstallUpdateAction);
registerAction2(RestartToUpdateAction);
