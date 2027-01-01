/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { Extensions, IConfigurationRegistry } from '@vswork/platform/configuration/common/configurationRegistry.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { DropOrPasteIntoCommands } from '@/vs/workbench/contrib/dropOrPasteInto/browser/commands.js';
import { DropOrPasteSchemaContribution, editorConfiguration } from '@/vs/workbench/contrib/dropOrPasteInto/browser/configurationSchema.js';

registerWorkbenchContribution2(DropOrPasteIntoCommands.ID, DropOrPasteIntoCommands, WorkbenchPhase.Eventually);
registerWorkbenchContribution2(
    DropOrPasteSchemaContribution.ID,
    DropOrPasteSchemaContribution,
    WorkbenchPhase.Eventually
);

Registry.as<IConfigurationRegistry>(Extensions.Configuration).registerConfiguration(editorConfiguration);
