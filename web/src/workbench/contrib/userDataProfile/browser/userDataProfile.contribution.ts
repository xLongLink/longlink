/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/workbench/common/contributions.js';
import { UserDataProfilesWorkbenchContribution } from '@/workbench/contrib/userDataProfile/browser/userDataProfile.js';
import '@/workbench/contrib/userDataProfile/browser/userDataProfileActions.js';

registerWorkbenchContribution2(
    UserDataProfilesWorkbenchContribution.ID,
    UserDataProfilesWorkbenchContribution,
    WorkbenchPhase.BlockRestore
);
