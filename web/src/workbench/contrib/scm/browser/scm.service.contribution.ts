/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { InstantiationType, registerSingleton } from '@/platform/instantiation/common/extensions.js';

import { ISCMService, ISCMViewService } from '@/workbench/contrib/scm/common/scm.js';
import { SCMService } from '@/workbench/contrib/scm/common/scmService.js';
import { SCMViewService } from '@/workbench/contrib/scm/browser/scmViewService.js';

registerSingleton(ISCMService, SCMService, InstantiationType.Delayed);
registerSingleton(ISCMViewService, SCMViewService, InstantiationType.Delayed);
