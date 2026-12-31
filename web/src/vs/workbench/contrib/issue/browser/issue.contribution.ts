/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '@vswork/core/common/uri.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { Categories } from '@vswork/platform/action/common/actionCommonCategories.js';
import { Action2, MenuId, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';

const reportIssue = 'workbench.action.openIssueReporter';

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: reportIssue,
                title: localize2('reportIssue', 'Report Issue...'),
                category: Categories.Help,
                f1: true,
                menu: { id: MenuId.MenubarHelpMenu, group: '3_feedback', order: 3 }
            });
        }

        async run(accessor: ServicesAccessor): Promise<void> {
            if (accessor.get(IConfigurationService).getValue<boolean>('telemetry.feedback.enabled') === false) {
                accessor.get(INotificationService).info(localize('disabled', 'Feedback is disabled.'));
                return;
            }
            const url = accessor.get(IProductService).reportIssueUrl;
            if (url) {
                await accessor.get(IOpenerService).open(URI.parse(url), { openExternal: true });
            }
        }
    }
);

CommandsRegistry.registerCommandAlias('vscode.openIssueReporter', reportIssue);
