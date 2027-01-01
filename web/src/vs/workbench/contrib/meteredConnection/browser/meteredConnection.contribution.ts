/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize, localize2 } from '@vswork/core/nls.js';
import { Action2, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import {
    METERED_CONNECTION_SETTING_KEY,
    MeteredConnectionSettingValue
} from '@vswork/platform/meteredConnection/common/meteredConnection.js';
import { IQuickInputService, IQuickPickItem } from '@vswork/platform/quickinput/common/quickInput.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { MeteredConnectionStatusContribution } from '@/vs/workbench/contrib/meteredConnection/browser/meteredConnectionStatus.js';

import '@vswork/platform/meteredConnection/common/meteredConnection.config.contribution.js';

registerWorkbenchContribution2(
    MeteredConnectionStatusContribution.ID,
    MeteredConnectionStatusContribution,
    WorkbenchPhase.AfterRestored
);

registerAction2(
    class ConfigureMeteredConnectionAction extends Action2 {
        static readonly ID = 'workbench.action.configureMeteredConnection';

        constructor() {
            super({
                id: ConfigureMeteredConnectionAction.ID,
                title: localize2('configureMeteredConnection', 'Configure Metered Connection'),
                f1: true
            });
        }

        override async run(accessor: ServicesAccessor): Promise<void> {
            const quickInputService = accessor.get(IQuickInputService);
            const configurationService = accessor.get(IConfigurationService);

            const currentValue =
                configurationService.getValue<MeteredConnectionSettingValue>(METERED_CONNECTION_SETTING_KEY);

            const picks: (IQuickPickItem & { value: MeteredConnectionSettingValue })[] = [
                {
                    value: 'auto',
                    label: localize('meteredConnection.auto', 'Auto'),
                    description: localize(
                        'meteredConnection.auto.description',
                        'Detect metered connections automatically'
                    ),
                    picked: currentValue === 'auto'
                },
                {
                    value: 'on',
                    label: localize('meteredConnection.on', 'On'),
                    description: localize('meteredConnection.on.description', 'Always treat the connection as metered'),
                    picked: currentValue === 'on'
                },
                {
                    value: 'off',
                    label: localize('meteredConnection.off', 'Off'),
                    description: localize('meteredConnection.off.description', 'Never treat the connection as metered'),
                    picked: currentValue === 'off'
                }
            ];

            const pick = await quickInputService.pick(picks, {
                placeHolder: localize('meteredConnection.placeholder', 'Select Metered Connection Mode'),
                activeItem: picks.find((p) => p.picked)
            });

            if (pick) {
                await configurationService.updateValue(METERED_CONNECTION_SETTING_KEY, pick.value);
            }
        }
    }
);
