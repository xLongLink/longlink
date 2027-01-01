/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { BrowserResourcePerformanceMarks, BrowserStartupTimings } from '@/vs/workbench/contrib/performance/browser/startupTimings.js';

// -- startup timings

registerWorkbenchContribution2(
    BrowserResourcePerformanceMarks.ID,
    BrowserResourcePerformanceMarks,
    WorkbenchPhase.Eventually
);

registerWorkbenchContribution2(BrowserStartupTimings.ID, BrowserStartupTimings, WorkbenchPhase.Eventually);
