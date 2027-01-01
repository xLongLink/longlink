/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';

import { ITimelineService } from '@/vs/workbench/contrib/timeline/common/timeline.js';
import { TimelineService } from '@/vs/workbench/contrib/timeline/common/timelineService.js';

registerSingleton(ITimelineService, TimelineService, InstantiationType.Delayed);
