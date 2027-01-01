/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';

import { IGitService } from '@/vs/workbench/contrib/git/common/gitService.js';
import { GitService } from '@/vs/workbench/contrib/git/browser/gitService.js';

registerSingleton(IGitService, GitService, InstantiationType.Delayed);
