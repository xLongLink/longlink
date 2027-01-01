/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { RemoteStartEntry } from '@/vs/workbench/contrib/remote/browser/remoteStartEntry.js';

registerWorkbenchContribution2(RemoteStartEntry.ID, RemoteStartEntry, WorkbenchPhase.AfterRestored);
