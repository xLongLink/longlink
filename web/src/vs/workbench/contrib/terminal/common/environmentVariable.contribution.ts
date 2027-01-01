/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';

import { IEnvironmentVariableService } from '@/vs/workbench/contrib/terminal/common/environmentVariable.js';
import { EnvironmentVariableService } from '@/vs/workbench/contrib/terminal/common/environmentVariableService.js';

registerSingleton(IEnvironmentVariableService, EnvironmentVariableService, InstantiationType.Delayed);
