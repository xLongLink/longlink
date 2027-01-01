/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { UserDataProfilesWorkbenchContribution } from '@/vs/workbench/contrib/userDataProfile/browser/userDataProfile.js';
import '@/vs/workbench/contrib/userDataProfile/browser/userDataProfileActions.js';

registerWorkbenchContribution2(
    UserDataProfilesWorkbenchContribution.ID,
    UserDataProfilesWorkbenchContribution,
    WorkbenchPhase.BlockRestore
);
