/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { IAccountPolicyGateService, whenAccountPolicySettled } from '@/vs/workbench/services/policies/common/accountPolicyService.js';
import { AccountPolicyGateContribution } from '@/vs/workbench/services/policies/browser/accountPolicyGateContribution.js';

registerWorkbenchContribution2(
    AccountPolicyGateContribution.ID,
    AccountPolicyGateContribution,
    WorkbenchPhase.AfterRestored
);

CommandsRegistry.registerCommand('_workbench.whenAccountPolicySettled', (accessor) =>
    whenAccountPolicySettled(accessor.get(IAccountPolicyGateService))
);
