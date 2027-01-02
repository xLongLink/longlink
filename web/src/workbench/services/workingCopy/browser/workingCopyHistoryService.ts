/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { InstantiationType, registerSingleton } from '@/platform/instantiation/common/extensions.js';
import { IWorkingCopyHistoryService } from '@/workbench/services/workingCopy/common/workingCopyHistory.js';
import { WorkingCopyHistoryService } from '@/workbench/services/workingCopy/common/workingCopyHistoryService.js';

registerSingleton(IWorkingCopyHistoryService, WorkingCopyHistoryService, InstantiationType.Delayed);
