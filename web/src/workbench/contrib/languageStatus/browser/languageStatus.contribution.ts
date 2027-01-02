/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerAction2 } from '@/platform/actions/common/actions.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/workbench/common/contributions.js';
import { LanguageStatusContribution, ResetAction } from '@/workbench/contrib/languageStatus/browser/languageStatus.js';

registerWorkbenchContribution2(LanguageStatusContribution.Id, LanguageStatusContribution, WorkbenchPhase.AfterRestored);
registerAction2(ResetAction);
