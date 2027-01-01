/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize2 } from '@/vs/nls.js';
import { Action2, registerAction2 } from '@/vs/platform/actions/common/actions.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { ToggleActivityBarVisibilityActionId } from '@/vs/workbench/browser/actions/layoutActions.js';
import { ActivityBarPosition, LayoutSettings } from '@/vs/workbench/services/layout/browser/layoutService.js';

export function registerActivityBarVisibilityAction(
    configurationService: IConfigurationService,
    getVisiblePosition: () => ActivityBarPosition
) {
    return registerAction2(
        class extends Action2 {
            constructor() {
                super({
                    id: ToggleActivityBarVisibilityActionId,
                    title: localize2('toggleActivityBar', 'Toggle Activity Bar Visibility')
                });
            }
            run(): Promise<void> {
                const value =
                    configurationService.getValue(LayoutSettings.ACTIVITY_BAR_LOCATION) === ActivityBarPosition.HIDDEN
                        ? getVisiblePosition()
                        : ActivityBarPosition.HIDDEN;
                return configurationService.updateValue(LayoutSettings.ACTIVITY_BAR_LOCATION, value);
            }
        }
    );
}
