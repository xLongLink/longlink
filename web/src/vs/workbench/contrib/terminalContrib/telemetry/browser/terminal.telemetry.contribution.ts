/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { TerminalTelemetryContribution } from '@/vs/workbench/contrib/terminalContrib/telemetry/browser/terminalTelemetry.js';

registerWorkbenchContribution2(
    TerminalTelemetryContribution.ID,
    TerminalTelemetryContribution,
    WorkbenchPhase.AfterRestored
);
