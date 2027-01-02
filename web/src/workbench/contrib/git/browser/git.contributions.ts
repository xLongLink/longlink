/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { InstantiationType, registerSingleton } from '@/platform/instantiation/common/extensions.js';

import { IGitService } from '@/workbench/contrib/git/common/gitService.js';
import { GitService } from '@/workbench/contrib/git/browser/gitService.js';

registerSingleton(IGitService, GitService, InstantiationType.Delayed);
