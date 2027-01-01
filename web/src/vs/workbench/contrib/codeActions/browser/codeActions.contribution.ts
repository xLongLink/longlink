/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Extensions, IConfigurationRegistry } from '@vswork/platform/configuration/common/configurationRegistry.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import {
    CodeActionsContribution,
    editorConfiguration,
    notebookEditorConfiguration
} from '@/vs/workbench/contrib/codeActions/browser/codeActionsContribution.js';

Registry.as<IConfigurationRegistry>(Extensions.Configuration).registerConfiguration(editorConfiguration);

Registry.as<IConfigurationRegistry>(Extensions.Configuration).registerConfiguration(notebookEditorConfiguration);

registerWorkbenchContribution2(CodeActionsContribution.ID, CodeActionsContribution, WorkbenchPhase.Eventually);
