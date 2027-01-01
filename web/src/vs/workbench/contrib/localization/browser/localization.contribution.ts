/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { BaseLocalizationWorkbenchContribution } from '@/vs/workbench/contrib/localization/common/localization.contribution.js';

export class WebLocalizationWorkbenchContribution extends BaseLocalizationWorkbenchContribution {
    static readonly ID = 'workbench.contrib.webLocalization';
}

registerWorkbenchContribution2(
    WebLocalizationWorkbenchContribution.ID,
    WebLocalizationWorkbenchContribution,
    WorkbenchPhase.Eventually
);
