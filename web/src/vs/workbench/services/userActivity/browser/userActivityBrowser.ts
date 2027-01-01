/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { userActivityRegistry } from '@/vs/workbench/services/userActivity/common/userActivityRegistry.js';
import { DomActivityTracker } from '@/vs/workbench/services/userActivity/browser/domActivityTracker.js';

userActivityRegistry.add(DomActivityTracker);
